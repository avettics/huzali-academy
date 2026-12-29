import { createHash } from "node:crypto";

import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";

import { paymentAttempts, paymentProviderEvents } from "@/database/schema";
import type { Database } from "@/database/types";

import { verifyAttempt } from "./online";
import type { PaystackVerifier } from "./paystack";
import { findProviderPayment, syncDispute, syncPaymentRefunds } from "./refunds";
import {
  findContribution,
  isSupportReference,
  recordSupportDispute,
  syncContributionRefunds,
  verifyContribution,
} from "@/modules/support/contributions";
import { supportContributions } from "@/database/schema";
import { eachRecord, throwFailure } from "@/modules/maintenance/each-record";
import { safeErrorText } from "@/shared/safe-error";

/*
 * Paystack webhooks. The signature is checked by the route (over the exact
 * bytes received) before anything here runs. An event only prompts a
 * lookup with Paystack's API (the transaction, the payment's refunds, or
 * the dispute); its content is never treated as evidence. So duplicate,
 * late and out-of-order events lead to the same result. Events for
 * references we did not create, and event types we do not use, are kept
 * and marked processed without effect.
 *
 *   charge.success                  verify our attempt
 *   refund.pending|processing|needs-attention|failed|processed
 *                                   look up the payment's refunds
 *   charge.dispute.create|remind|resolve
 *                                   look up the dispute (and refunds)
 *
 * Support contributions (references HZS-…) go through the same events:
 * their charges are verified, their refunds recorded and their disputes
 * noted for staff (modules/support).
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
 * customer, card or authorisation details. Returns the event to process:
 * null for a duplicate charge.success, the stored event again for a
 * repeated refund or dispute event.
 */
function amountOf(value: unknown) {
  const n = typeof value === "string" && /^\d{1,15}$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isSafeInteger(n) ? n : null;
}

export async function storeEvent(db: Database, body: unknown, rawBody: Buffer) {
  const eventType = text(pick(body, "event")) ?? "unknown";
  const data = pick(body, "data");
  const transaction = pick(data, "transaction");
  const dispute = eventType.startsWith("charge.dispute.");
  // A charge's own id; for a dispute, the disputed transaction's id.
  const transactionId = dispute
    ? text(pick(transaction, "id") ?? (typeof transaction === "object" ? undefined : transaction))
    : eventType.startsWith("charge.")
      ? text(pick(data, "id"))
      : null;
  const reference =
    text(pick(data, "reference")) ??
    text(pick(data, "transaction_reference")) ??
    text(pick(transaction, "reference"));
  const dedupeKey =
    eventType === "charge.success" && transactionId
      ? `${eventType}:${transactionId}`
      : `${eventType}:${createHash("sha256").update(rawBody).digest("hex")}`;
  const payload = {
    event: eventType,
    data: {
      id: text(pick(data, "id")),
      reference,
      status: text(pick(data, "status")),
      // A number for charges; refund events send it as a numeric string.
      amount: amountOf(pick(data, "amount")),
      currency: text(pick(data, "currency")),
      channel: text(pick(data, "channel")),
      domain: text(pick(data, "domain")),
      paid_at: text(pick(data, "paid_at")),
      refund_reference: text(pick(data, "refund_reference")),
      resolution: text(pick(data, "resolution")),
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
  if (event) return event;
  // Paystack's refund events carry no refund id, so two refunds of the same
  // amount send identical bodies. Refund and dispute events only prompt an
  // idempotent lookup, so a repeated one is processed again rather than
  // dropped (charge.success is deduplicated by transaction id as before).
  if (eventType.startsWith("refund.") || eventType.startsWith("charge.dispute.")) {
    const [existing] = await db
      .select()
      .from(paymentProviderEvents)
      .where(
        and(
          eq(paymentProviderEvents.provider, "paystack"),
          eq(paymentProviderEvents.dedupeKey, dedupeKey),
        ),
      );
    return existing ?? null;
  }
  return null;
}

/* Acts on one stored event: looks up what it names with Paystack, if it is ours. */
async function act(db: Database, paystack: PaystackVerifier, event: Event, now: Date) {
  const type = event.eventType;
  if (type === "charge.success" && event.reference) {
    if (isSupportReference(event.reference)) {
      const [contribution] = await db
        .select()
        .from(supportContributions)
        .where(eq(supportContributions.reference, event.reference));
      if (contribution) await verifyContribution(db, paystack, contribution, now);
      return;
    }
    const [attempt] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.reference, event.reference));
    if (attempt) await verifyAttempt(db, paystack, attempt, now);
    return;
  }
  if (type.startsWith("refund.")) {
    const named = { transactionId: event.providerTransactionId, reference: event.reference };
    let payment = await findProviderPayment(db, paystack, named);
    let contribution = payment ? null : await findContribution(db, paystack, named);
    if (!payment && !contribution) {
      // Paystack's live refund events carry the refund's id, and a reference
      // that is not the transaction's, but no transaction id. Ask Paystack
      // which transaction the refund belongs to (never trusting the body).
      const refundId = (event.payload.data as { id?: unknown } | undefined)?.id;
      if (
        typeof refundId === "number" ||
        (typeof refundId === "string" && /^\d+$/.test(refundId))
      ) {
        const refund = await paystack.fetchRefund(String(refundId));
        if (refund?.transactionId && (!refund.domain || refund.domain === paystack.mode)) {
          const owner = { transactionId: refund.transactionId };
          payment = await findProviderPayment(db, paystack, owner);
          if (!payment) contribution = await findContribution(db, paystack, owner);
        }
      }
    }
    if (payment) await syncPaymentRefunds(db, paystack, payment, now);
    else if (contribution) await syncContributionRefunds(db, paystack, contribution, now);
    return;
  }
  if (type.startsWith("charge.dispute.")) {
    const disputeId = (event.payload.data as { id?: unknown } | undefined)?.id;
    if (typeof disputeId === "string" && disputeId) {
      const matched = await syncDispute(db, paystack, disputeId, now);
      if (!matched) await recordSupportDispute(db, paystack, disputeId, type);
    }
  }
}

export async function processEvent(
  db: Database,
  paystack: PaystackVerifier,
  event: Event,
  now = new Date(),
) {
  try {
    await act(db, paystack, event, now);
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
        // Error type, SQLSTATE and constraint only: never query parameters,
        // the request or the provider's response.
        lastError: safeErrorText(error),
      })
      .where(eq(paymentProviderEvents.id, event.id));
    throw error;
  }
}

/* Retries stored events that were not processed (the server stopped, Paystack was down). */
export async function processPendingEvents(
  db: Database,
  paystack: PaystackVerifier,
  now = new Date(),
  batch = 50,
  onFailure = throwFailure,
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
  // processEvent records the failure on the event; after MAX_ATTEMPTS it is
  // left for staff (the refund and dispute sweeps still find what it named).
  return eachRecord(pending, {
    id: (event) => event.id,
    work: (event) => processEvent(db, paystack, event, now),
    onFailure,
  });
}
