import { createHmac } from "node:crypto";

import { eq } from "drizzle-orm";

import type { PaystackConfig } from "@/config/env";
import { applications, paymentAttempts } from "@/database/schema";
import type { Database } from "@/database/types";
import { startCheckout, verifyAttempt } from "@/modules/payments/online";
import { createPaystackClient, type PaystackClient } from "@/modules/payments/paystack";

/*
 * A stand-in for Paystack's HTTP API (MOCKED: no request leaves the
 * process). The real client code runs against it, so requests, headers
 * and response parsing are exercised; only Paystack itself is simulated.
 * Response shapes follow the official OpenAPI specification.
 */

export const FAKE_SECRET = "sk_test_fake_secret_for_tests_only";
export const FAKE_WEBHOOK_SECRET = "whsec_fake_for_tests_only";

type Transaction = {
  id: number;
  reference: string;
  amount: number;
  currency: string;
  status: string;
  domain: string;
  channel: string | null;
  paid_at: string | null;
};

/* Unique across fake instances, as Paystack's transaction ids are. */
let nextTransactionId = 5_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;

export class FakePaystack {
  transactions = new Map<string, Transaction>();
  requests: { method: string; path: string; body: unknown; authorization: string | null }[] = [];
  /* Set to make the next calls fail. */
  failInitialize: "network" | "server" | "rejected" | null = null;
  failVerify: "network" | "server" | null = null;
  checkoutHost = "checkout.paystack.com";

  constructor(readonly mode: "test" | "live" = "test") {}

  config(overrides: Partial<PaystackConfig> = {}): PaystackConfig {
    return {
      secretKey: FAKE_SECRET,
      mode: this.mode,
      webhookSecret: null,
      apiUrl: "https://api.paystack.test",
      checkoutHosts: ["checkout.paystack.com"],
      callbackUrl: "http://localhost:3000/apply/application",
      ...overrides,
    };
  }

  client(overrides: Partial<PaystackConfig> = {}): PaystackClient {
    return createPaystackClient(this.config(overrides), this.fetch);
  }

  /* The applicant completes checkout (or the provider reports another outcome). */
  settle(
    reference: string,
    outcome: Partial<
      Pick<Transaction, "status" | "amount" | "currency" | "domain" | "channel">
    > = {},
  ) {
    const transaction = this.transactions.get(reference);
    if (!transaction) throw new Error(`No fake transaction ${reference}`);
    Object.assign(transaction, { status: "success", channel: "card", ...outcome });
    if (transaction.status === "success") transaction.paid_at = new Date().toISOString();
    return transaction;
  }

  /* A webhook body and headers for a transaction, signed like Paystack signs them. */
  webhook(
    reference: string,
    scheme: "secret-key" | "timestamped" = "secret-key",
    options: { secret?: string; timestamp?: number } = {},
  ) {
    const transaction = this.transactions.get(reference)!;
    const body = JSON.stringify({
      event: "charge.success",
      data: {
        ...transaction,
        customer: { email: "should-not-be-stored@example.com" },
        authorization: { last4: "4081", authorization_code: "AUTH_secret" },
      },
    });
    if (scheme === "secret-key") {
      const signature = createHmac("sha512", options.secret ?? FAKE_SECRET)
        .update(body)
        .digest("hex");
      return {
        body,
        headers: { "content-type": "application/json", "x-paystack-signature": signature },
      };
    }
    const t = options.timestamp ?? Math.floor(Date.now() / 1000);
    const signature = createHmac("sha512", options.secret ?? FAKE_WEBHOOK_SECRET)
      .update(`${t}.${body}`)
      .digest("hex");
    return {
      body,
      headers: {
        "content-type": "application/json",
        "paystack-signature": `t=${t},v1=key_1:${signature}`,
      },
    };
  }

  fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    this.requests.push({
      method: init?.method ?? "GET",
      path: url.pathname,
      body,
      authorization: headers.get("authorization"),
    });
    const json = (status: number, payload: unknown) =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (headers.get("authorization") !== `Bearer ${FAKE_SECRET}`) {
      return json(401, { status: false, message: "Invalid key" });
    }

    if (url.pathname === "/transaction/initialize" && init?.method === "POST") {
      if (this.failInitialize === "network") throw new TypeError("fetch failed");
      if (this.failInitialize === "server")
        return json(502, { status: false, message: "Bad gateway" });
      if (this.failInitialize === "rejected")
        return json(400, { status: false, message: "Invalid amount" });
      const reference = String(body!.reference);
      if (this.transactions.has(reference)) {
        return json(400, { status: false, message: "Duplicate Transaction Reference" });
      }
      this.transactions.set(reference, {
        id: nextTransactionId++,
        reference,
        amount: Number(body!.amount),
        currency: String(body!.currency),
        status: "abandoned",
        domain: this.mode,
        channel: null,
        paid_at: null,
      });
      return json(200, {
        status: true,
        message: "Authorization URL created",
        data: {
          authorization_url: `https://${this.checkoutHost}/${reference.slice(-8).toLowerCase()}`,
          access_code: "access_fake",
          reference,
        },
      });
    }

    const verify = /^\/transaction\/verify\/(.+)$/.exec(url.pathname);
    if (verify && (init?.method ?? "GET") === "GET") {
      if (this.failVerify === "network") throw new TypeError("fetch failed");
      if (this.failVerify === "server") return json(500, { status: false, message: "Error" });
      const transaction = this.transactions.get(decodeURIComponent(verify[1]));
      if (!transaction)
        return json(404, { status: false, message: "Transaction reference not found" });
      return json(200, { status: true, message: "Verification successful", data: transaction });
    }
    return json(404, { status: false, message: "Not found" });
  }) as typeof fetch;
}

/*
 * Pays an application's registration fee end to end through the real
 * services: checkout is started, the fake provider reports success and
 * the attempt is verified. Returns the attempt reference.
 */
export async function payRegistrationFee(
  db: Database,
  applicationId: string,
  fake = new FakePaystack(),
  outcome: Parameters<FakePaystack["settle"]>[1] = {},
  at?: Date,
) {
  const paystack = fake.client();
  const [application] = await db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId));
  // Tests often run on fixed dates: pay a minute after applying unless told otherwise.
  const now = at ?? new Date(application.submittedAt.getTime() + 60_000);
  const result = await startCheckout(db, paystack, application, now);
  if (result.status === "paid") return null;
  const attempts = await db
    .select()
    .from(paymentAttempts)
    .where(eq(paymentAttempts.applicationId, applicationId));
  const open = attempts.find((a) => a.status === "pending")!;
  fake.settle(open.reference, outcome);
  await verifyAttempt(db, paystack, open, now);
  return open.reference;
}
