import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";

import {
  applications,
  enrollments,
  feeObligations,
  paymentAllocations,
  paymentAttempts,
  paymentDisputes,
  paymentRefunds,
  payments,
  reconciliationIssues,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { recordAudit } from "@/modules/audit/record";
import { eachRecord, throwFailure } from "@/modules/maintenance/each-record";

import type { PaystackVerifier, ProviderDispute, ProviderRefund } from "./paystack";

/*
 * Refunds and disputes (chargebacks) of online payments, reconciled from
 * Paystack's Refund and Dispute APIs. Refunds are made in the Paystack
 * dashboard (or by Paystack when a dispute is lost); nothing here starts
 * one.
 *
 * - Evidence is the API, never a webhook body: an event only says which
 *   payment to look up, so duplicate, late and out-of-order events all
 *   lead to the same current state.
 * - History is kept: refund and dispute rows are never deleted, payments
 *   keep their amount, and allocations are reversed (never edited); a
 *   partly refunded allocation is replaced by a smaller one for the same
 *   fee. Money is never moved to a fee it did not pay.
 * - Money counts as paid until a refund is "processed". Then it is applied
 *   once: the payment counts for its amount less applied refunds, and any
 *   fee no longer covered becomes outstanding again.
 * - Nothing changes an application or enrolment. Every processed refund,
 *   failed refund, refund needing bank details and dispute opens an issue
 *   for staff, naming the application and enrolment it may affect.
 */

type Payment = typeof payments.$inferSelect;
type Refund = typeof paymentRefunds.$inferSelect;
type RefundStatus = Refund["status"];
type IssueKind = typeof reconciliationIssues.$inferInsert.kind;

/* Paystack's documented refund statuses. */
const REFUND_STATUS: Record<string, RefundStatus> = {
  pending: "pending",
  processing: "processing",
  "needs-attention": "needs_attention",
  failed: "failed",
  processed: "processed",
};
export const OPEN_REFUND_STATUSES = ["pending", "processing", "needs_attention"] as const;
const FINAL_REFUND_STATUSES: readonly RefundStatus[] = ["processed", "failed"];

/*
 * An undocumented status is recorded as given and treated as still in
 * progress: nothing is applied, and it is checked again.
 */
export const refundStatusFor = (providerStatus: string): RefundStatus =>
  REFUND_STATUS[providerStatus.toLowerCase()] ?? "processing";

/* Paystack marks a dispute finished with status "resolved" (or a resolved date). */
const disputeResolved = (dispute: Pick<ProviderDispute, "status" | "resolvedAt">) =>
  dispute.status.toLowerCase() === "resolved" || dispute.resolvedAt !== null;

/* How often open refunds and disputes are looked up again. */
const RECHECK_AFTER_MS = 10 * 60_000;
/* How far back the periodic sweep lists refunds and disputes. */
const SWEEP_DAYS = 7;
const SWEEP_MAX_PAGES = 5;

/*
 * The recorded online payment a Paystack transaction became, if it is ours
 * and was made in the mode the server runs in.
 */
export async function findProviderPayment(
  db: Database,
  paystack: Pick<PaystackVerifier, "mode">,
  match: { transactionId?: string | null; reference?: string | null },
) {
  const conditions = [
    match.transactionId ? eq(payments.providerTransactionId, match.transactionId) : null,
    match.reference ? eq(payments.providerReference, match.reference) : null,
  ].filter((c) => c !== null);
  for (const condition of conditions) {
    const [row] = await db
      .select({ payment: payments, mode: paymentAttempts.mode })
      .from(payments)
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
      .where(and(eq(payments.provider, "paystack"), condition));
    if (row) return row.mode === paystack.mode ? row.payment : null;
  }
  return null;
}

/* What staff need to know about an application a refund or dispute touches. */
async function affected(tx: Database, applicationId: string) {
  const [application] = await tx
    .select({ status: applications.status, reference: applications.reference })
    .from(applications)
    .where(eq(applications.id, applicationId));
  const enrolment = await tx
    .select({ id: enrollments.id, status: enrollments.status })
    .from(enrollments)
    .where(eq(enrollments.applicationId, applicationId));
  return {
    applicationStatus: application?.status ?? null,
    enrollments: enrolment.map((e) => ({ id: e.id, status: e.status })),
  };
}

/* Opens an issue for a refund or dispute, once per kind and subject. */
async function raiseIssue(
  tx: Database,
  payment: Payment,
  kind: IssueKind,
  subject: { refundId: string } | { disputeId: string },
  details: Record<string, unknown>,
) {
  if (!payment.paymentAttemptId) return;
  const [issue] = await tx
    .insert(reconciliationIssues)
    .values({
      kind,
      applicationId: payment.applicationId,
      paymentAttemptId: payment.paymentAttemptId,
      paymentId: payment.id,
      ...subject,
      details: { ...details, ...(await affected(tx, payment.applicationId)) },
    })
    .onConflictDoNothing()
    .returning({ id: reconciliationIssues.id });
  if (issue) {
    await recordAudit(tx, "system", {
      action: "reconciliation_issue.opened",
      entityType: "reconciliation_issue",
      entityId: issue.id,
      data: { kind, paymentId: payment.id, ...subject },
    });
  }
}

async function appliedRefundTotal(tx: Database, paymentId: string) {
  const [{ total }] = await tx
    .select({ total: sql<string>`coalesce(sum(${paymentRefunds.amountMinor}), 0)` })
    .from(paymentRefunds)
    .where(and(eq(paymentRefunds.paymentId, paymentId), isNotNull(paymentRefunds.appliedAt)));
  return Number(total);
}

type AllocationChange = {
  obligationId: string;
  kind: string;
  fromMinor: number;
  toMinor: number;
  reopened: boolean;
};

/*
 * Takes a processed refund out of what its payment paid, without moving
 * money between fees: first from the payment's unallocated money, then from
 * its allocations in the reverse of the order they were made (other fees,
 * newest first, before the registration fee). An allocation the refund
 * reaches is reversed (kept) and, if part of it remains, a smaller one is
 * recorded for the same fee. Fees not reached keep their allocations; a fee
 * the refund reaches is owed again for what it no longer covers.
 */
async function takeRefundFromAllocations(
  tx: Database,
  payment: Payment,
  refund: Refund,
  now: Date,
) {
  const live = await tx
    .select({
      id: paymentAllocations.id,
      obligationId: paymentAllocations.obligationId,
      amountMinor: paymentAllocations.amountMinor,
      kind: feeObligations.kind,
      status: feeObligations.status,
    })
    .from(paymentAllocations)
    .innerJoin(feeObligations, eq(feeObligations.id, paymentAllocations.obligationId))
    .where(and(eq(paymentAllocations.paymentId, payment.id), isNull(paymentAllocations.reversedAt)))
    .orderBy(
      sql`CASE ${feeObligations.kind} WHEN 'registration' THEN 1 ELSE 0 END`,
      desc(feeObligations.createdAt),
    );
  const allocated = live.reduce((sum, a) => sum + a.amountMinor, 0);
  // Before this refund was marked applied, the payment counted for amount - alreadyApplied.
  const appliedBefore = (await appliedRefundTotal(tx, payment.id)) - refund.amountMinor;
  const unallocated = Math.max(0, payment.amountMinor - appliedBefore - allocated);
  const creditUsedMinor = Math.min(unallocated, refund.amountMinor);
  let remaining = refund.amountMinor - creditUsedMinor;

  const changes: AllocationChange[] = [];
  for (const allocation of live) {
    if (remaining <= 0) break;
    const taken = Math.min(allocation.amountMinor, remaining);
    remaining -= taken;
    await tx
      .update(paymentAllocations)
      .set({ reversedAt: now })
      .where(eq(paymentAllocations.id, allocation.id));
    const [reopened] = await tx
      .update(feeObligations)
      .set({ status: "outstanding" })
      .where(
        and(eq(feeObligations.id, allocation.obligationId), eq(feeObligations.status, "settled")),
      )
      .returning({ id: feeObligations.id });
    const left = allocation.amountMinor - taken;
    if (left > 0) {
      await tx.insert(paymentAllocations).values({
        paymentId: payment.id,
        obligationId: allocation.obligationId,
        amountMinor: left,
        createdAt: now,
      });
    }
    changes.push({
      obligationId: allocation.obligationId,
      kind: allocation.kind,
      fromMinor: allocation.amountMinor,
      toMinor: left,
      reopened: Boolean(reopened),
    });
  }
  return { changes, creditUsedMinor };
}

/*
 * Applies a processed refund to its payment, inside the caller's
 * transaction (which holds the payment's lock). Returns false when the
 * refund does not fit the payment, which is left unchanged.
 */
async function applyRefund(tx: Database, payment: Payment, refund: Refund, now: Date) {
  const alreadyApplied = await appliedRefundTotal(tx, payment.id);
  const fits =
    refund.currency === payment.currency &&
    alreadyApplied + refund.amountMinor <= payment.amountMinor;
  if (!fits) {
    await raiseIssue(
      tx,
      payment,
      "refund_unmatched",
      { refundId: refund.id },
      {
        reason: refund.currency !== payment.currency ? "currency" : "exceeds_payment",
        refund: { amountMinor: refund.amountMinor, currency: refund.currency },
        payment: {
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          refundedMinor: alreadyApplied,
        },
      },
    );
    return false;
  }

  await tx.update(paymentRefunds).set({ appliedAt: now }).where(eq(paymentRefunds.id, refund.id));
  const refundedMinor = alreadyApplied + refund.amountMinor;
  const full = refundedMinor === payment.amountMinor;

  // A payment staff already reversed counts for nothing: only the record changes.
  let changes: AllocationChange[] = [];
  let creditUsedMinor = 0;
  if (payment.status === "confirmed") {
    ({ changes, creditUsedMinor } = await takeRefundFromAllocations(tx, payment, refund, now));
    if (full) {
      await tx.update(payments).set({ status: "refunded" }).where(eq(payments.id, payment.id));
    }
  }

  const details = {
    providerRefundId: refund.providerRefundId,
    refund: { amountMinor: refund.amountMinor, currency: refund.currency },
    payment: {
      amountMinor: payment.amountMinor,
      refundedMinor,
      status: full && payment.status === "confirmed" ? "refunded" : payment.status,
    },
    full,
    /* Unallocated money the refund used first, then each fee it was taken from. */
    creditUsedMinor,
    allocationChanges: changes,
    reopenedObligations: changes.filter((c) => c.reopened).map((c) => c.obligationId),
  };
  await recordAudit(tx, "system", {
    action: full ? "payment.refunded" : "payment.partially_refunded",
    entityType: "payment",
    entityId: payment.id,
    data: { refundId: refund.id, ...details },
  });
  await raiseIssue(tx, payment, "provider_reversed", { refundId: refund.id }, details);
  return true;
}

/*
 * Records what Paystack reports about one refund of a payment, and acts on
 * it once: an issue for a refund needing bank details or failing, and the
 * refund applied when processed. Safe to repeat and to run concurrently.
 */
export async function recordRefund(
  db: Database,
  paymentId: string,
  reported: ProviderRefund,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .for("update");
    if (!payment) return null;
    const status = refundStatusFor(reported.status);

    let [refund] = await tx
      .select()
      .from(paymentRefunds)
      .where(
        and(
          eq(paymentRefunds.provider, "paystack"),
          eq(paymentRefunds.providerRefundId, reported.id),
        ),
      )
      .for("update");
    if (refund && refund.paymentId !== payment.id) return refund.status;

    if (!refund) {
      [refund] = await tx
        .insert(paymentRefunds)
        .values({
          paymentId: payment.id,
          provider: "paystack",
          providerRefundId: reported.id,
          amountMinor: reported.amountMinor,
          currency: reported.currency,
          status,
          providerStatus: reported.status,
          providerDisputeId: reported.disputeId,
          refundedAt: reported.refundedAt,
          lastCheckedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      await recordAudit(tx, "system", {
        action: "payment_refund.recorded",
        entityType: "payment_refund",
        entityId: refund.id,
        data: {
          paymentId: payment.id,
          providerRefundId: reported.id,
          amountMinor: reported.amountMinor,
          currency: reported.currency,
          status,
        },
      });
    } else if (FINAL_REFUND_STATUSES.includes(refund.status) || refund.status === status) {
      // Final, or nothing new: a repeated or late report changes nothing.
      [refund] = await tx
        .update(paymentRefunds)
        .set({ lastCheckedAt: now, updatedAt: now })
        .where(eq(paymentRefunds.id, refund.id))
        .returning();
    } else {
      const from = refund.status;
      [refund] = await tx
        .update(paymentRefunds)
        .set({
          status,
          providerStatus: reported.status,
          providerDisputeId: reported.disputeId ?? refund.providerDisputeId,
          refundedAt: reported.refundedAt ?? refund.refundedAt,
          lastCheckedAt: now,
          updatedAt: now,
        })
        .where(eq(paymentRefunds.id, refund.id))
        .returning();
      await recordAudit(tx, "system", {
        action: "payment_refund.status_changed",
        entityType: "payment_refund",
        entityId: refund.id,
        data: { paymentId: payment.id, from, to: status },
      });
    }

    const subject = { refundId: refund.id };
    const summary = {
      providerRefundId: refund.providerRefundId,
      refund: { amountMinor: refund.amountMinor, currency: refund.currency },
    };
    if (refund.status === "needs_attention") {
      await raiseIssue(tx, payment, "refund_needs_attention", subject, summary);
    } else if (refund.status === "failed") {
      await raiseIssue(tx, payment, "refund_failed", subject, summary);
    } else if (refund.status === "processed" && !refund.appliedAt) {
      await applyRefund(tx, payment, refund, now);
    }
    return refund.status;
  });
}

/*
 * Records what Paystack reports about a dispute: an issue when it opens
 * and when it is resolved. A dispute never changes a balance by itself:
 * money returned through it arrives as a refund (picked up by
 * syncPaymentRefunds) and is applied like any refund, within what is left
 * of the payment. A chargeback Paystack never reports as a refund is
 * recorded by staff reversing the payment.
 */
export async function recordDispute(
  db: Database,
  paymentId: string,
  reported: ProviderDispute,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId))
      .for("update");
    if (!payment) return null;
    const values = {
      status: reported.status,
      resolution: reported.resolution,
      refundAmountMinor: reported.refundAmountMinor,
      currency: reported.currency,
      dueAt: reported.dueAt,
      resolvedAt: disputeResolved(reported) ? (reported.resolvedAt ?? now) : null,
      lastCheckedAt: now,
      updatedAt: now,
    };
    let [dispute] = await tx
      .select()
      .from(paymentDisputes)
      .where(
        and(
          eq(paymentDisputes.provider, "paystack"),
          eq(paymentDisputes.providerDisputeId, reported.id),
        ),
      )
      .for("update");
    if (dispute && dispute.paymentId !== payment.id) return dispute.status;
    const summary = {
      providerDisputeId: reported.id,
      status: reported.status,
      resolution: reported.resolution,
      dueAt: reported.dueAt?.toISOString() ?? null,
      refundAmountMinor: reported.refundAmountMinor,
      currency: reported.currency,
    };

    if (!dispute) {
      [dispute] = await tx
        .insert(paymentDisputes)
        .values({
          paymentId: payment.id,
          provider: "paystack",
          providerDisputeId: reported.id,
          ...values,
          createdAt: now,
        })
        .returning();
      await recordAudit(tx, "system", {
        action: "payment_dispute.opened",
        entityType: "payment_dispute",
        entityId: dispute.id,
        data: { paymentId: payment.id, ...summary },
      });
      await raiseIssue(tx, payment, "dispute_opened", { disputeId: dispute.id }, summary);
    } else {
      const changed =
        dispute.status !== values.status ||
        dispute.resolution !== values.resolution ||
        (dispute.resolvedAt === null) !== (values.resolvedAt === null);
      // A resolved dispute stays resolved, whatever a late report says.
      const resolvedAt = dispute.resolvedAt ?? values.resolvedAt;
      [dispute] = await tx
        .update(paymentDisputes)
        .set(changed ? { ...values, resolvedAt } : { lastCheckedAt: now, updatedAt: now })
        .where(eq(paymentDisputes.id, dispute.id))
        .returning();
      if (changed) {
        await recordAudit(tx, "system", {
          action: "payment_dispute.updated",
          entityType: "payment_dispute",
          entityId: dispute.id,
          data: { paymentId: payment.id, ...summary },
        });
      }
    }
    if (dispute.resolvedAt) {
      // Money goes back only through a refund (a lost or accepted dispute
      // makes Paystack refund); the dispute itself changes no balance.
      const [{ linked }] = await tx
        .select({ linked: sql<string>`coalesce(sum(${paymentRefunds.amountMinor}), 0)` })
        .from(paymentRefunds)
        .where(
          and(
            eq(paymentRefunds.paymentId, payment.id),
            eq(paymentRefunds.providerDisputeId, reported.id),
            isNotNull(paymentRefunds.appliedAt),
          ),
        );
      const refundAppliedMinor = Number(linked);
      await raiseIssue(
        tx,
        payment,
        "dispute_resolved",
        { disputeId: dispute.id },
        {
          ...summary,
          refundAppliedMinor,
          paymentRefundedMinor: await appliedRefundTotal(tx, payment.id),
          awaitingRefund: (await disputeShortfall(tx, dispute.id)) > 0,
        },
      );
    }
    return dispute.status;
  });
}

/* Looks up every refund of a payment with Paystack and records each. */
export async function syncPaymentRefunds(
  db: Database,
  paystack: PaystackVerifier,
  payment: Pick<Payment, "id" | "providerTransactionId">,
  now = new Date(),
) {
  if (!payment.providerTransactionId) return 0;
  let recorded = 0;
  for (let page = 1; page <= SWEEP_MAX_PAGES; page++) {
    const result = await paystack.listRefunds({
      transactionId: payment.providerTransactionId,
      page,
      perPage: 100,
    });
    for (const refund of result.items) {
      if (refund.transactionId && refund.transactionId !== payment.providerTransactionId) continue;
      if (refund.domain && refund.domain !== paystack.mode) continue;
      await recordRefund(db, payment.id, refund, now);
      recorded++;
    }
    if (page >= result.pageCount) break;
  }
  return recorded;
}

/* Looks up a dispute by Paystack's id and records it, then the payment's refunds. */
export async function syncDispute(
  db: Database,
  paystack: PaystackVerifier,
  providerDisputeId: string,
  now = new Date(),
) {
  const dispute = await paystack.fetchDispute(providerDisputeId);
  if (!dispute || (dispute.domain && dispute.domain !== paystack.mode)) return false;
  const payment = await findProviderPayment(db, paystack, {
    transactionId: dispute.transactionId,
    reference: dispute.transactionReference,
  });
  if (!payment) return false;
  // Refunds first, so a resolved dispute's issue says what was refunded.
  await syncPaymentRefunds(db, paystack, payment, now);
  await recordDispute(db, payment.id, dispute, now);
  return true;
}

/*
 * Scheduled refund reconciliation: open refunds are looked up again, and
 * refunds Paystack lists for the last week are matched to our payments, so
 * a refund whose webhook never arrived (or a dashboard refund that sent
 * none) is still found. Returns how many refunds were recorded or checked.
 */
export async function reconcileRefunds(
  db: Database,
  paystack: PaystackVerifier,
  now = new Date(),
  batch = 50,
  onFailure = throwFailure,
) {
  const open = await db
    .select({ refund: paymentRefunds, mode: paymentAttempts.mode })
    .from(paymentRefunds)
    .innerJoin(payments, eq(payments.id, paymentRefunds.paymentId))
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
    .where(
      and(
        inArray(paymentRefunds.status, [...OPEN_REFUND_STATUSES]),
        lte(paymentRefunds.lastCheckedAt, new Date(now.getTime() - RECHECK_AFTER_MS)),
        eq(paymentAttempts.mode, paystack.mode),
      ),
    )
    .orderBy(asc(paymentRefunds.lastCheckedAt))
    .limit(batch);
  // Marked as looked at even when Paystack has no answer, so it goes to the
  // back of the queue instead of being first on every run.
  const touch = (refund: Refund) =>
    db.update(paymentRefunds).set({ lastCheckedAt: now }).where(eq(paymentRefunds.id, refund.id));
  let checked = await eachRecord(open, {
    id: ({ refund }) => refund.id,
    work: async ({ refund }) => {
      const reported = await paystack.fetchRefund(refund.providerRefundId);
      if (reported) await recordRefund(db, refund.paymentId, reported, now);
      else await touch(refund);
    },
    defer: ({ refund }) => touch(refund),
    onFailure,
  });

  const from = new Date(now.getTime() - SWEEP_DAYS * 86_400_000);
  for (let page = 1; page <= SWEEP_MAX_PAGES; page++) {
    const result = await paystack.listRefunds({ from, to: now, page, perPage: 100 });
    await eachRecord(result.items, {
      id: (refund) => `paystack refund ${refund.id}`,
      work: async (refund) => {
        if (refund.domain && refund.domain !== paystack.mode) return;
        const payment = await findProviderPayment(db, paystack, {
          transactionId: refund.transactionId,
          reference: refund.transactionReference,
        });
        if (!payment) return;
        await recordRefund(db, payment.id, refund, now);
        checked++;
      },
      onFailure,
    });
    if (page >= result.pageCount) break;
  }
  return checked;
}

/*
 * Scheduled dispute reconciliation: unresolved disputes are looked up
 * again, and disputes Paystack lists for the last week are matched to our
 * payments. Returns how many disputes were recorded or checked.
 */
export async function reconcileDisputes(
  db: Database,
  paystack: PaystackVerifier,
  now = new Date(),
  batch = 50,
  onFailure = throwFailure,
) {
  const open = await db
    .select({ providerDisputeId: paymentDisputes.providerDisputeId })
    .from(paymentDisputes)
    .innerJoin(payments, eq(payments.id, paymentDisputes.paymentId))
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
    .where(
      and(
        isNull(paymentDisputes.resolvedAt),
        lte(paymentDisputes.lastCheckedAt, new Date(now.getTime() - RECHECK_AFTER_MS)),
        eq(paymentAttempts.mode, paystack.mode),
      ),
    )
    .orderBy(asc(paymentDisputes.lastCheckedAt))
    .limit(batch);
  // Resolved disputes whose issue is still open stay watched, so a refund
  // Paystack records late is still applied (and staff see it).
  const awaiting = await db
    .selectDistinct({ providerDisputeId: paymentDisputes.providerDisputeId })
    .from(paymentDisputes)
    .innerJoin(payments, eq(payments.id, paymentDisputes.paymentId))
    .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
    .innerJoin(
      reconciliationIssues,
      and(
        eq(reconciliationIssues.disputeId, paymentDisputes.id),
        eq(reconciliationIssues.kind, "dispute_resolved"),
        eq(reconciliationIssues.status, "open"),
      ),
    )
    .where(
      and(
        isNotNull(paymentDisputes.resolvedAt),
        eq(payments.status, "confirmed"),
        lte(paymentDisputes.lastCheckedAt, new Date(now.getTime() - RECHECK_AFTER_MS)),
        eq(paymentAttempts.mode, paystack.mode),
      ),
    )
    .limit(batch);
  const touch = (providerDisputeId: string) =>
    db
      .update(paymentDisputes)
      .set({ lastCheckedAt: now })
      .where(
        and(
          eq(paymentDisputes.provider, "paystack"),
          eq(paymentDisputes.providerDisputeId, providerDisputeId),
        ),
      );
  let checked = await eachRecord([...open, ...awaiting], {
    id: ({ providerDisputeId }) => `paystack dispute ${providerDisputeId}`,
    work: async ({ providerDisputeId }) => {
      if (!(await syncDispute(db, paystack, providerDisputeId, now)))
        await touch(providerDisputeId);
    },
    defer: ({ providerDisputeId }) => touch(providerDisputeId),
    onFailure,
  });

  const from = new Date(now.getTime() - SWEEP_DAYS * 86_400_000);
  for (let page = 1; page <= SWEEP_MAX_PAGES; page++) {
    const result = await paystack.listDisputes({ from, to: now, page, perPage: 100 });
    await eachRecord(result.items, {
      id: (dispute) => `paystack dispute ${dispute.id}`,
      work: async (dispute) => {
        if (dispute.domain && dispute.domain !== paystack.mode) return;
        const payment = await findProviderPayment(db, paystack, {
          transactionId: dispute.transactionId,
          reference: dispute.transactionReference,
        });
        if (!payment) return;
        await recordDispute(db, payment.id, dispute, now);
        checked++;
      },
      onFailure,
    });
    if (page >= result.pageCount) break;
  }
  return checked;
}

/*
 * Staff "Check refunds and disputes with Paystack" for one payment. Reads
 * only; Paystack being unreachable is reported, nothing is assumed.
 */
export async function checkPaymentWithProvider(
  db: Database,
  paystack: PaystackVerifier,
  payment: Payment,
  now = new Date(),
) {
  const refunds = await syncPaymentRefunds(db, paystack, payment, now);
  const disputes = await db
    .select({ providerDisputeId: paymentDisputes.providerDisputeId })
    .from(paymentDisputes)
    .where(eq(paymentDisputes.paymentId, payment.id));
  for (const { providerDisputeId } of disputes) {
    await syncDispute(db, paystack, providerDisputeId, now);
  }
  return { refunds, disputes: disputes.length };
}

/*
 * How much money a resolved dispute returned to the customer that the
 * payment still counts: 0 when the dispute was declined, its refund was
 * applied, or the payment no longer counts (refunded or reversed).
 */
export async function disputeShortfall(db: Database, disputeId: string) {
  const [row] = await db
    .select({ dispute: paymentDisputes, payment: payments })
    .from(paymentDisputes)
    .innerJoin(payments, eq(payments.id, paymentDisputes.paymentId))
    .where(eq(paymentDisputes.id, disputeId));
  if (!row || !row.dispute.resolvedAt) return 0;
  const { dispute, payment } = row;
  if (dispute.resolution?.toLowerCase() === "declined" || payment.status !== "confirmed") return 0;
  const expected = Math.min(dispute.refundAmountMinor ?? payment.amountMinor, payment.amountMinor);
  const linked = await db
    .select({ amountMinor: paymentRefunds.amountMinor })
    .from(paymentRefunds)
    .where(
      and(
        eq(paymentRefunds.paymentId, payment.id),
        eq(paymentRefunds.providerDisputeId, dispute.providerDisputeId),
        isNotNull(paymentRefunds.appliedAt),
      ),
    );
  return Math.max(0, expected - linked.reduce((t, r) => t + r.amountMinor, 0));
}
