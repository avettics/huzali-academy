import { createHash } from "node:crypto";

import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";

import { paymentAttempts, paymentProviderEvents } from "@/database/schema";
import type { Database } from "@/database/types";

import { verifyAttempt } from "./online";
import type { PaystackClient } from "./paystack";

/*
 * Paystack webhooks. The signature is checked by the route (over the exact
 * bytes received) before anything here runs. An event only prompts a
 * verification of our attempt with Paystack's API; its content is never
 * treated as proof of payment. Events for references we did not create
 * are kept and marked processed without effect.
 */

const MAX_ATTEMPTS = 10;

type Event = typeof paymentProviderEvents.$inferSelect;

function pick(value: unknown, key: string) {
  return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
}
const text = (value: unknown) =>
  typeof value === "string"
    ? value.slice(0, 200)
    : typeof value === "number"
      ? String(value)
      : null;

/*
 * Stores a signed event once. Only what reconciliation needs is kept: no
 * customer, card or authorisation details. Returns the stored event, or
 * null for a duplicate delivery.
 */
export async function storeEvent(db: Database, body: unknown, rawBody: Buffer) {
  const eventType = text(pick(body, "event")) ?? "unknown";
  const data = pick(body, "data");
  const transactionId = text(pick(data, "id"));
  const reference = text(pick(data, "reference"));
  const dedupeKey =
    eventType === "charge.success" && transactionId
      ? `${eventType}:${transactionId}`
      : `${eventType}:${createHash("sha256").update(rawBody).digest("hex")}`;
  const payload = {
    event: eventType,
    data: {
      id: transactionId,
      reference,
      status: text(pick(data, "status")),
      amount: typeof pick(data, "amount") === "number" ? pick(data, "amount") : null,
      currency: text(pick(data, "currency")),
      channel: text(pick(data, "channel")),
      domain: text(pick(data, "domain")),
      paid_at: text(pick(data, "paid_at")),
    },
  };
  const [event] = await db
    .insert(paymentProviderEvents)
    .values({
      provider: "paystack",
      eventType,
      dedupeKey,
      reference,
      providerTransactionId: transactionId,
      payload,
    })
    .onConflictDoNothing()
    .returning();
  return event ?? null;
}

/* Acts on one stored event: verifies the attempt it names, if it is ours. */
export async function processEvent(
  db: Database,
  paystack: PaystackClient,
  event: Event,
  now = new Date(),
) {
  try {
    if (event.eventType === "charge.success" && event.reference) {
      const [attempt] = await db
        .select()
        .from(paymentAttempts)
        .where(eq(paymentAttempts.reference, event.reference));
      if (attempt) await verifyAttempt(db, paystack, attempt, now);
    }
    await db
      .update(paymentProviderEvents)
      .set({
        processedAt: now,
        attempts: sql`${paymentProviderEvents.attempts} + 1`,
        lastError: null,
      })
      .where(eq(paymentProviderEvents.id, event.id));
  } catch (error) {
    await db
      .update(paymentProviderEvents)
      .set({
        attempts: sql`${paymentProviderEvents.attempts} + 1`,
        lastError: String(error instanceof Error ? error.message : error).slice(0, 500),
      })
      .where(eq(paymentProviderEvents.id, event.id));
    throw error;
  }
}

/* Retries stored events that were not processed (the server stopped, Paystack was down). */
export async function processPendingEvents(
  db: Database,
  paystack: PaystackClient,
  now = new Date(),
  batch = 50,
) {
  const pending = await db
    .select()
    .from(paymentProviderEvents)
    .where(
      and(
        isNull(paymentProviderEvents.processedAt),
        lt(paymentProviderEvents.attempts, MAX_ATTEMPTS),
      ),
    )
    .orderBy(asc(paymentProviderEvents.receivedAt))
    .limit(batch);
  let processed = 0;
  for (const event of pending) {
    try {
      await processEvent(db, paystack, event, now);
      processed++;
    } catch {
      // Recorded on the event; retried on the next run.
    }
  }
  return processed;
}
