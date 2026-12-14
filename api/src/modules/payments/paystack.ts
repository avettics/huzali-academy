import { createHmac, timingSafeEqual } from "node:crypto";

import type { PaystackConfig } from "@/config/env";

/*
 * Paystack's HTTP API, as published in its official OpenAPI specification
 * (PaystackOSS/openapi): POST /transaction/initialize and
 * GET /transaction/verify/{reference}, authenticated with the secret key.
 * Amounts are integers in the currency's smallest unit. Nothing here
 * decides whether money was received: callers compare what verify
 * returns with what they expected.
 */

const TIMEOUT_MS = 15_000;

/* The fields of a verified transaction this system relies on. */
export type VerifiedTransaction = {
  id: string;
  /* Paystack's mode for the transaction ("test" or "live"). */
  domain: string;
  status: string;
  reference: string;
  amountMinor: number;
  currency: string;
  channel: string | null;
  paidAt: Date | null;
};

export type InitializeInput = {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  channels: string[] | null;
  metadata: Record<string, string>;
};

/*
 * "rejected": Paystack answered and refused (no checkout exists).
 * "unreachable": no usable answer (network, timeout, 5xx, malformed); the
 * transaction may or may not exist, so it must be verified before retrying.
 */
export class PaystackError extends Error {
  constructor(
    readonly kind: "rejected" | "unreachable",
    message: string,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "PaystackError";
  }
}

export type PaystackClient = {
  mode: "test" | "live";
  callbackUrl: string;
  initialize(input: InitializeInput): Promise<{ checkoutUrl: string; reference: string }>;
  /* null when Paystack has no transaction with this reference. */
  verify(reference: string): Promise<VerifiedTransaction | null>;
  /* Whether a webhook request carries a valid signature for its exact body. */
  verifyWebhook(headers: Record<string, unknown>, rawBody: Buffer, now?: Date): boolean;
  /* Whether a checkout address is one we are willing to send an applicant to. */
  isCheckoutUrl(url: string): boolean;
};

type Fetch = typeof fetch;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function parseTransaction(data: unknown): VerifiedTransaction | null {
  const d = record(data);
  if (!d) return null;
  const id = typeof d.id === "number" || typeof d.id === "string" ? String(d.id) : null;
  const amount = d.amount;
  if (
    !id ||
    typeof d.domain !== "string" ||
    typeof d.status !== "string" ||
    typeof d.reference !== "string" ||
    typeof amount !== "number" ||
    !Number.isSafeInteger(amount) ||
    typeof d.currency !== "string"
  ) {
    return null;
  }
  const paidAt = typeof d.paid_at === "string" ? new Date(d.paid_at) : null;
  return {
    id,
    domain: d.domain,
    status: d.status,
    reference: d.reference,
    amountMinor: amount,
    currency: d.currency.toUpperCase(),
    channel: typeof d.channel === "string" ? d.channel : null,
    paidAt: paidAt && !Number.isNaN(paidAt.getTime()) ? paidAt : null,
  };
}

/* Equal-length constant-time comparison of two hex digests. */
function sameHex(expected: Buffer, hex: string) {
  if (!/^[0-9a-f]{128}$/i.test(hex)) return false;
  const given = Buffer.from(hex, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/* Paystack's timestamped scheme: header "t=<unix seconds>,v1=<kid>:<hex>[,v1=…]". */
const SIGNATURE_TOLERANCE_SECONDS = 300;

function verifyTimestamped(header: string, rawBody: Buffer, secret: string, now: Date) {
  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1") signatures.push(value.slice(value.indexOf(":") + 1));
  }
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }
  const expected = createHmac("sha512", secret).update(`${timestamp}.`).update(rawBody).digest();
  return signatures.some((hex) => sameHex(expected, hex));
}

export function createPaystackClient(
  config: PaystackConfig,
  fetchImpl: Fetch = fetch,
): PaystackClient {
  const headers = {
    authorization: `Bearer ${config.secretKey}`,
    "content-type": "application/json",
    accept: "application/json",
  };

  async function send(path: string, init: RequestInit) {
    let response: Response;
    try {
      response = await fetchImpl(`${config.apiUrl}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new PaystackError("unreachable", "Paystack could not be reached.");
    }
    let body: Record<string, unknown> | null = null;
    try {
      body = record(await response.json());
    } catch {
      body = null;
    }
    return { status: response.status, body };
  }

  return {
    mode: config.mode,
    callbackUrl: config.callbackUrl,

    async initialize(input) {
      const { status, body } = await send("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email: input.email,
          amount: input.amountMinor,
          currency: input.currency,
          reference: input.reference,
          callback_url: config.callbackUrl,
          metadata: input.metadata,
          ...(input.channels && { channels: input.channels }),
        }),
      });
      if (status >= 500 || !body) {
        throw new PaystackError("unreachable", "Paystack did not complete the request.", status);
      }
      const data = record(body.data);
      if (status >= 200 && status < 300 && body.status === true && data) {
        const checkoutUrl = data.authorization_url;
        const reference = data.reference;
        if (typeof checkoutUrl === "string" && typeof reference === "string") {
          return { checkoutUrl, reference };
        }
        throw new PaystackError("unreachable", "Paystack's response was incomplete.", status);
      }
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        throw new PaystackError("rejected", "Paystack refused to start the payment.", status);
      }
      throw new PaystackError("unreachable", "Paystack did not complete the request.", status);
    },

    async verify(reference) {
      const { status, body } = await send(`/transaction/verify/${encodeURIComponent(reference)}`, {
        method: "GET",
      });
      if (status === 404) return null;
      if (status >= 200 && status < 300 && body?.status === true) {
        const transaction = parseTransaction(body.data);
        if (transaction) return transaction;
      }
      throw new PaystackError("unreachable", "Paystack could not verify the payment now.", status);
    },

    verifyWebhook(requestHeaders, rawBody, now = new Date()) {
      if (config.webhookSecret) {
        const header = requestHeaders["paystack-signature"];
        return (
          typeof header === "string" &&
          verifyTimestamped(header, rawBody, config.webhookSecret, now)
        );
      }
      const header = requestHeaders["x-paystack-signature"];
      if (typeof header !== "string") return false;
      const expected = createHmac("sha512", config.secretKey).update(rawBody).digest();
      return sameHex(expected, header);
    },

    isCheckoutUrl(url) {
      try {
        const parsed = new URL(url);
        return (
          parsed.protocol === "https:" &&
          !parsed.username &&
          !parsed.password &&
          config.checkoutHosts.includes(parsed.hostname.toLowerCase())
        );
      } catch {
        return false;
      }
    },
  };
}
