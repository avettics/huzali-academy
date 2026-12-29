import { createHmac, timingSafeEqual } from "node:crypto";

import type { PaystackConfig, PaystackVerifyConfig } from "@/config/env";

/*
 * Paystack's HTTP API, as published in its official documentation and
 * OpenAPI specification (PaystackOSS/openapi), authenticated with the
 * secret key. Amounts are integers in the currency's smallest unit.
 *
 * Reading (PaystackVerifier): GET /transaction/verify/{reference},
 * GET /refund, GET /refund/{id}, GET /dispute, GET /dispute/{id}.
 * Checkout (PaystackClient, the API only): POST /transaction/initialize.
 * Nothing here creates a refund or answers a dispute, and nothing here
 * decides whether money was received: callers compare what Paystack
 * reports with what they expected.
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

/*
 * A refund as Paystack's Refund API reports it (GET /refund, GET /refund/:id).
 * Statuses documented: pending, processing, needs-attention, failed, processed.
 */
export type ProviderRefund = {
  id: string;
  transactionId: string | null;
  transactionReference: string | null;
  amountMinor: number;
  currency: string;
  status: string;
  domain: string | null;
  disputeId: string | null;
  refundedAt: Date | null;
};

/*
 * A dispute (chargeback) as Paystack's Dispute API reports it. Statuses
 * documented: awaiting-merchant-feedback, awaiting-bank-feedback, pending,
 * resolved (and archived); resolutions: merchant-accepted, declined.
 */
export type ProviderDispute = {
  id: string;
  transactionId: string | null;
  transactionReference: string | null;
  status: string;
  resolution: string | null;
  refundAmountMinor: number | null;
  currency: string | null;
  domain: string | null;
  dueAt: Date | null;
  resolvedAt: Date | null;
};

export type ListQuery = { from?: Date; to?: Date; page?: number; perPage?: number };
export type Page<T> = { items: T[]; pageCount: number };

export type InitializeInput = {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  channels: string[] | null;
  metadata: Record<string, string>;
  /* Where checkout returns the payer; the configured callback by default. */
  callbackUrl?: string;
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

/*
 * Read-only access: what verification and reconciliation need. This is all
 * the maintenance job is given.
 */
export type PaystackVerifier = {
  mode: "test" | "live";
  /* null when Paystack has no transaction with this reference. */
  verify(reference: string): Promise<VerifiedTransaction | null>;
  /* Refunds of one transaction (by Paystack transaction id), or all refunds in a period. */
  listRefunds(query: ListQuery & { transactionId?: string }): Promise<Page<ProviderRefund>>;
  /* null when Paystack has no refund with this id. */
  fetchRefund(id: string): Promise<ProviderRefund | null>;
  listDisputes(query: ListQuery): Promise<Page<ProviderDispute>>;
  /* null when Paystack has no dispute with this id. */
  fetchDispute(id: string): Promise<ProviderDispute | null>;
};

/* The API's client: reading, plus hosted checkout and webhook signatures. */
export type PaystackClient = PaystackVerifier & {
  callbackUrl: string;
  initialize(input: InitializeInput): Promise<{ checkoutUrl: string; reference: string }>;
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

const idText = (value: unknown) =>
  typeof value === "number" || (typeof value === "string" && value !== "") ? String(value) : null;
const date = (value: unknown) => {
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
/* Paystack reports amounts as integers (sometimes as numeric strings in webhooks). */
const minor = (value: unknown) => {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/* The transaction a refund or dispute belongs to: an id, or an object with id and reference. */
function transactionOf(value: unknown) {
  const t = record(value);
  if (t) {
    return {
      id: idText(t.id),
      reference: typeof t.reference === "string" ? t.reference : null,
    };
  }
  return { id: idText(value), reference: null };
}

export function parseRefund(data: unknown): ProviderRefund | null {
  const d = record(data);
  if (!d) return null;
  const id = idText(d.id);
  const amount = minor(d.amount);
  if (!id || amount === null || amount === 0 || typeof d.status !== "string") return null;
  if (typeof d.currency !== "string") return null;
  const transaction = transactionOf(d.transaction);
  const dispute = record(d.dispute);
  return {
    id,
    transactionId: transaction.id,
    transactionReference:
      transaction.reference ??
      (typeof d.transaction_reference === "string" ? d.transaction_reference : null),
    amountMinor: amount,
    currency: d.currency.toUpperCase(),
    status: d.status,
    domain: typeof d.domain === "string" ? d.domain : null,
    disputeId: dispute ? idText(dispute.id) : idText(d.dispute),
    refundedAt: date(d.refunded_at),
  };
}

export function parseDispute(data: unknown): ProviderDispute | null {
  const d = record(data);
  if (!d) return null;
  const id = idText(d.id);
  if (!id || typeof d.status !== "string") return null;
  const transaction = transactionOf(d.transaction);
  return {
    id,
    transactionId: transaction.id,
    transactionReference:
      transaction.reference ??
      (typeof d.transaction_reference === "string" ? d.transaction_reference : null),
    status: d.status,
    resolution: typeof d.resolution === "string" && d.resolution ? d.resolution : null,
    refundAmountMinor: minor(d.refund_amount),
    currency: typeof d.currency === "string" ? d.currency.toUpperCase() : null,
    domain: typeof d.domain === "string" ? d.domain : null,
    dueAt: date(d.dueAt ?? d.due_at),
    resolvedAt: date(d.resolvedAt ?? d.resolved_at),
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

function transport(config: PaystackVerifyConfig, fetchImpl: Fetch) {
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
  return send;
}

function listPath(path: string, query: ListQuery & { transactionId?: string }) {
  const params = new URLSearchParams();
  if (query.transactionId) params.set("transaction", query.transactionId);
  if (query.from) params.set("from", query.from.toISOString());
  if (query.to) params.set("to", query.to.toISOString());
  params.set("perPage", String(query.perPage ?? 100));
  params.set("page", String(query.page ?? 1));
  return `${path}?${params.toString()}`;
}

function pageCount(body: Record<string, unknown>) {
  const meta = record(body.meta);
  const count = meta?.pageCount;
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : 1;
}

/* Read-only Paystack access (verification and reconciliation). */
export function createPaystackVerifier(
  config: PaystackVerifyConfig,
  fetchImpl: Fetch = fetch,
): PaystackVerifier {
  const send = transport(config, fetchImpl);

  async function list<T>(path: string, parse: (data: unknown) => T | null): Promise<Page<T>> {
    const { status, body } = await send(path, { method: "GET" });
    if (status >= 200 && status < 300 && body?.status === true && Array.isArray(body.data)) {
      const items: T[] = [];
      for (const entry of body.data) {
        const item = parse(entry);
        // An entry we cannot read is an answer we cannot trust: try again later.
        if (!item) throw new PaystackError("unreachable", "Paystack's response was incomplete.");
        items.push(item);
      }
      return { items, pageCount: pageCount(body) };
    }
    throw new PaystackError("unreachable", "Paystack could not list records now.", status);
  }

  async function fetchOne<T>(path: string, parse: (data: unknown) => T | null) {
    const { status, body } = await send(path, { method: "GET" });
    if (status === 404) return null;
    if (status >= 200 && status < 300 && body?.status === true) {
      const item = parse(body.data);
      if (item) return item;
    }
    throw new PaystackError("unreachable", "Paystack could not answer now.", status);
  }

  return {
    mode: config.mode,

    async verify(reference) {
      const { status, body } = await send(`/transaction/verify/${encodeURIComponent(reference)}`, {
        method: "GET",
      });
      // Paystack answers 400 with this code, not 404, for a reference it does not know.
      if (body?.code === "transaction_not_found") return null;
      if (status >= 200 && status < 300 && body?.status === true) {
        const transaction = parseTransaction(body.data);
        if (transaction) return transaction;
      }
      throw new PaystackError("unreachable", "Paystack could not verify the payment now.", status);
    },

    listRefunds: (query) => list(listPath("/refund", query), parseRefund),
    fetchRefund: (id) => fetchOne(`/refund/${encodeURIComponent(id)}`, parseRefund),
    listDisputes: (query) => list(listPath("/dispute", query), parseDispute),
    fetchDispute: (id) => fetchOne(`/dispute/${encodeURIComponent(id)}`, parseDispute),
  };
}

/* The API's Paystack client: reading, hosted checkout and webhook signatures. */
export function createPaystackClient(
  config: PaystackConfig,
  fetchImpl: Fetch = fetch,
): PaystackClient {
  const send = transport(config, fetchImpl);
  return {
    ...createPaystackVerifier(config, fetchImpl),
    callbackUrl: config.callbackUrl,

    async initialize(input) {
      const { status, body } = await send("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email: input.email,
          amount: input.amountMinor,
          currency: input.currency,
          reference: input.reference,
          callback_url: input.callbackUrl ?? config.callbackUrl,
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
