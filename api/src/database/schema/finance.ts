import { sql } from "drizzle-orm";
import {
  bigint,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { feeDefinitions, feeKind } from "@/database/schema/academy";
import { adminUsers } from "@/database/schema/admin";
import { timestamps } from "@/database/schema/common";
import { applications } from "@/database/schema/people";

export const obligationStatus = pgEnum("obligation_status", [
  "outstanding",
  "settled",
  "waived",
  "cancelled",
]);
/*
 * "mobile_money" and "other" are for online payments: Paystack reports the
 * channel ("mobile_money" may be M-Pesa or another wallet), and money is
 * recorded whatever channel it arrived through.
 */
export const paymentMethod = pgEnum("payment_method", [
  "mpesa",
  "bank_transfer",
  "cash",
  "card",
  "mobile_money",
  "other",
]);
/* "provider": verified with the payment provider (Paystack); never typed in. */
export const paymentSource = pgEnum("payment_source", ["applicant", "admin", "provider"]);
export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "confirmed",
  "failed",
  "reversed",
]);

/*
 * What an applicant owes, copied from the fee definition at the time it was
 * charged. Amount, currency, kind and links are fixed by a database trigger,
 * and rows cannot be deleted; only the status may change.
 */
export const feeObligations = pgTable(
  "fee_obligations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    feeDefinitionId: uuid("fee_definition_id")
      .notNull()
      .references(() => feeDefinitions.id, { onDelete: "restrict" }),
    kind: feeKind("kind").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    dueOn: date("due_on", { mode: "string" }),
    status: obligationStatus("status").notNull().default("outstanding"),
    ...timestamps,
  },
  (t) => [
    unique("fee_obligations_application_fee_key").on(t.applicationId, t.feeDefinitionId),
    index("fee_obligations_fee_definition_idx").on(t.feeDefinitionId),
    check("fee_obligations_amount_non_negative", sql`${t.amountMinor} >= 0`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /* The application the payment is for; it settles that application's fees. */
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    method: paymentMethod("method").notNull(),
    providerReference: text("provider_reference"),
    status: paymentStatus("status").notNull().default("pending"),
    /*
     * Client-supplied key (the API's Idempotency-Key header) for payments
     * recorded by an administrator: a retried request finds the payment it
     * already created instead of recording the money twice.
     */
    idempotencyKey: uuid("idempotency_key"),
    /* "applicant" when claimed through the public form, else "admin". */
    source: paymentSource("source").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedByAdminId: uuid("verified_by_admin_id").references(() => adminUsers.id, {
      onDelete: "restrict",
    }),
    recordedByAdminId: uuid("recorded_by_admin_id").references(() => adminUsers.id, {
      onDelete: "restrict",
    }),
    /* Online payments: the provider, its transaction id and our checkout attempt. */
    provider: text("provider"),
    providerTransactionId: text("provider_transaction_id"),
    paymentAttemptId: uuid("payment_attempt_id").references(() => paymentAttempts.id, {
      onDelete: "restrict",
    }),
    ...timestamps,
  },
  (t) => [
    /* A provider's transaction becomes at most one payment. */
    uniqueIndex("payments_provider_transaction_key")
      .on(t.provider, t.providerTransactionId)
      .where(sql`${t.providerTransactionId} IS NOT NULL`),
    uniqueIndex("payments_attempt_key")
      .on(t.paymentAttemptId)
      .where(sql`${t.paymentAttemptId} IS NOT NULL`),
    check(
      "payments_provider_details",
      sql`(${t.source} = 'provider') = (${t.provider} IS NOT NULL AND ${t.providerTransactionId} IS NOT NULL AND ${t.paymentAttemptId} IS NOT NULL)`,
    ),
    /* A provider transaction (an M-Pesa code, say) is recorded only once. */
    uniqueIndex("payments_provider_reference_key")
      .on(t.method, t.providerReference)
      .where(sql`${t.providerReference} IS NOT NULL`),
    uniqueIndex("payments_idempotency_key")
      .on(t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    index("payments_application_idx").on(t.applicationId),
    index("payments_status_idx").on(t.status),
    check("payments_amount_positive", sql`${t.amountMinor} > 0`),
  ],
);

/*
 * How a payment is spread over obligations. A trigger locks the payment and
 * the obligation and rejects totals above either amount, mixed currencies or
 * another application's obligations. Allocations are never edited or
 * deleted; reversing a payment marks them reversed.
 */
export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    obligationId: uuid("obligation_id")
      .notNull()
      .references(() => feeObligations.id, { onDelete: "restrict" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /* Set when the payment is reversed; reversed allocations count for nothing. */
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
  },
  (t) => [
    unique("payment_allocations_payment_obligation_key").on(t.paymentId, t.obligationId),
    index("payment_allocations_obligation_idx").on(t.obligationId),
    check("payment_allocations_amount_positive", sql`${t.amountMinor} > 0`),
  ],
);

export const paymentAttemptStatus = pgEnum("payment_attempt_status", [
  /* Created here; the provider has not answered yet. */
  "initializing",
  /* Checkout created; the applicant may be paying. */
  "pending",
  /* The provider call failed ambiguously; verify before anything new. */
  "unknown",
  "succeeded",
  "failed",
  /* Never completed, or not found at the provider after the checking period. */
  "abandoned",
  /* Paid, but not for the expected amount, currency or mode: staff decide. */
  "mismatch",
]);

/*
 * One hosted-checkout attempt to pay an obligation. The amount comes from
 * the obligation, never from the browser. At most one attempt per
 * obligation is open at a time. Only verification with the provider moves
 * an attempt to "succeeded", which is final; a database trigger keeps the
 * money, links and reference fixed.
 */
export const paymentAttempts = pgTable(
  "payment_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    obligationId: uuid("obligation_id")
      .notNull()
      .references(() => feeObligations.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    /* The provider mode the attempt was made in ("test" or "live"). */
    mode: text("mode").notNull(),
    /* Our transaction reference, sent to the provider. */
    reference: text("reference").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    status: paymentAttemptStatus("status").notNull().default("initializing"),
    checkoutUrl: text("checkout_url"),
    providerTransactionId: text("provider_transaction_id"),
    channel: text("channel"),
    /* The provider's last reported transaction status, as given. */
    providerStatus: text("provider_status"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    nextCheckAt: timestamp("next_check_at", { withTimezone: true }),
    checkCount: integer("check_count").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique("payment_attempts_reference_key").on(t.reference),
    uniqueIndex("payment_attempts_one_open_per_obligation")
      .on(t.obligationId)
      .where(sql`${t.status} IN ('initializing', 'pending', 'unknown')`),
    uniqueIndex("payment_attempts_provider_transaction_key")
      .on(t.provider, t.providerTransactionId)
      .where(sql`${t.providerTransactionId} IS NOT NULL`),
    index("payment_attempts_application_idx").on(t.applicationId),
    index("payment_attempts_open_idx")
      .on(t.nextCheckAt)
      .where(sql`${t.status} IN ('initializing', 'pending', 'unknown')`),
    check("payment_attempts_amount_positive", sql`${t.amountMinor} > 0`),
    check("payment_attempts_provider", sql`${t.provider} = 'paystack'`),
    check("payment_attempts_mode", sql`${t.mode} IN ('test', 'live')`),
    check("payment_attempts_reference_format", sql`${t.reference} ~ '^[A-Za-z0-9.=-]{8,100}$'`),
    check(
      "payment_attempts_checkout_url_https",
      sql`${t.checkoutUrl} IS NULL OR ${t.checkoutUrl} LIKE 'https://%'`,
    ),
  ],
);

/*
 * Webhook inbox. Only events with a valid signature are stored, once each
 * (duplicates are absorbed by the key), with a minimal payload: no card,
 * customer or authorisation details. Processing re-verifies with the
 * provider; the event itself is never trusted as proof of payment.
 */
export const paymentProviderEvents = pgTable(
  "payment_provider_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    eventType: text("event_type").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    reference: text("reference"),
    providerTransactionId: text("provider_transaction_id"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => [
    unique("payment_provider_events_dedupe_key").on(t.provider, t.dedupeKey),
    index("payment_provider_events_unprocessed_idx")
      .on(t.receivedAt)
      .where(sql`${t.processedAt} IS NULL`),
    check("payment_provider_events_provider", sql`${t.provider} = 'paystack'`),
  ],
);

export const reconciliationIssueKind = pgEnum("reconciliation_issue_kind", [
  "amount_mismatch",
  "currency_mismatch",
  "mode_mismatch",
  /* A second successful payment for a fee that was already settled. */
  "duplicate_success",
  /* Paid after the application lapsed or was closed, or the intake was closed. */
  "paid_after_close",
  /* The provider reports a recorded payment as reversed. */
  "provider_reversed",
]);
export const reconciliationIssueStatus = pgEnum("reconciliation_issue_status", [
  "open",
  "resolved",
]);

/*
 * Something about real money that needs a person: recorded, never acted on
 * automatically. One issue per kind and attempt.
 */
export const reconciliationIssues = pgTable(
  "reconciliation_issues",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: reconciliationIssueKind("kind").notNull(),
    status: reconciliationIssueStatus("status").notNull().default("open"),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "restrict" }),
    paymentAttemptId: uuid("payment_attempt_id")
      .notNull()
      .references(() => paymentAttempts.id, { onDelete: "restrict" }),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "restrict" }),
    details: jsonb("details").$type<Record<string, unknown>>().notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByAdminId: uuid("resolved_by_admin_id").references(() => adminUsers.id, {
      onDelete: "restrict",
    }),
    resolutionNote: text("resolution_note"),
    ...timestamps,
  },
  (t) => [
    unique("reconciliation_issues_kind_attempt_key").on(t.kind, t.paymentAttemptId),
    index("reconciliation_issues_open_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'open'`),
    check(
      "reconciliation_issues_resolution",
      sql`(${t.status} = 'resolved') = (${t.resolvedAt} IS NOT NULL AND ${t.resolvedByAdminId} IS NOT NULL AND ${t.resolutionNote} IS NOT NULL)`,
    ),
  ],
);
