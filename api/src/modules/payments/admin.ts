import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import {
  applications,
  feeObligations,
  paymentAllocations,
  paymentAttempts,
  paymentDisputes,
  paymentRefunds,
  paymentReopenings,
  payments,
  reconciliationIssues,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { recordAudit } from "@/modules/audit/record";
import { AppError, conflict, invalidTransition, notFound, validationFailed } from "@/shared/errors";
import { id, parseInput } from "@/shared/validation";

import { REFUND_REVIEW_KINDS, paymentHold } from "./hold";
import {
  OPEN_ATTEMPT_STATUSES,
  PAYABLE_APPLICATION_STATUSES,
  paymentDueAt,
  recheckAttempt,
} from "./online";
import { PaystackError, type PaystackVerifier } from "./paystack";
import { OPEN_REFUND_STATUSES, checkPaymentWithProvider, disputeShortfall } from "./refunds";

/*
 * Staff views of online payments. There is deliberately no way to mark an
 * attempt paid: "Re-check with Paystack" asks the provider, and only its
 * verified answer records money.
 */

const attemptColumns = {
  id: paymentAttempts.id,
  reference: paymentAttempts.reference,
  mode: paymentAttempts.mode,
  status: paymentAttempts.status,
  providerStatus: paymentAttempts.providerStatus,
  amountMinor: paymentAttempts.amountMinor,
  currency: paymentAttempts.currency,
  channel: paymentAttempts.channel,
  createdAt: paymentAttempts.createdAt,
  resolvedAt: paymentAttempts.resolvedAt,
  lastCheckedAt: paymentAttempts.lastCheckedAt,
  checkCount: paymentAttempts.checkCount,
};

/* An application's checkout attempts, newest first. */
export async function listPaymentAttempts(ctx: AdminContext, applicationId: unknown) {
  const key = parseInput(id, applicationId);
  return adminRead(ctx, "academy.payments.manage", (db) =>
    db
      .select(attemptColumns)
      .from(paymentAttempts)
      .where(eq(paymentAttempts.applicationId, key))
      .orderBy(desc(paymentAttempts.createdAt)),
  );
}

export const attemptListSchema = z.strictObject({
  status: z.enum(paymentAttempts.status.enumValues).optional(),
});

/* Recent online payment attempts across applications, newest first. */
export async function listRecentPaymentAttempts(ctx: AdminContext, query: unknown) {
  const { status } = parseInput(attemptListSchema, query ?? {});
  return adminRead(ctx, "academy.payments.manage", (db) => {
    // The newest 200 are picked before joining, not after joining every attempt.
    const recent = db
      .select({ id: paymentAttempts.id })
      .from(paymentAttempts)
      .where(status ? eq(paymentAttempts.status, status) : undefined)
      .orderBy(desc(paymentAttempts.createdAt))
      .limit(200)
      .as("recent");
    return db
      .select({
        ...attemptColumns,
        applicationId: paymentAttempts.applicationId,
        applicationReference: applications.reference,
        /* What the payment is for: the kind of fee it pays. */
        purpose: feeObligations.kind,
      })
      .from(recent)
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, recent.id))
      .innerJoin(applications, eq(applications.id, paymentAttempts.applicationId))
      .innerJoin(feeObligations, eq(feeObligations.id, paymentAttempts.obligationId))
      .orderBy(desc(paymentAttempts.createdAt));
  });
}

/* "Re-check with Paystack": verifies the attempt now and records the answer. */
export async function recheckPaymentAttempt(
  ctx: AdminContext,
  paystack: PaystackVerifier | null,
  attemptId: unknown,
) {
  const key = parseInput(id, attemptId);
  return adminRead(ctx, "academy.payments.manage", async (db) => {
    const [attempt] = await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, key));
    if (!attempt) throw notFound("Payment attempt");
    const status = await recheckAttempt(db, paystack, attempt, ctx.actor!);
    return { id: attempt.id, status };
  });
}

export const issueListSchema = z.strictObject({
  status: z.enum(reconciliationIssues.status.enumValues).optional(),
});

/* Payment issues for staff, newest first (open ones by default). */
export async function listReconciliationIssues(ctx: AdminContext, query: unknown) {
  const { status } = parseInput(issueListSchema, query ?? {});
  const rows = await adminRead(ctx, "academy.payments.manage", (db) =>
    db
      .select({
        id: reconciliationIssues.id,
        kind: reconciliationIssues.kind,
        status: reconciliationIssues.status,
        applicationId: reconciliationIssues.applicationId,
        applicationReference: applications.reference,
        paymentAttemptId: reconciliationIssues.paymentAttemptId,
        paymentId: reconciliationIssues.paymentId,
        refundId: reconciliationIssues.refundId,
        disputeId: reconciliationIssues.disputeId,
        details: reconciliationIssues.details,
        createdAt: reconciliationIssues.createdAt,
        resolvedAt: reconciliationIssues.resolvedAt,
        resolutionNote: reconciliationIssues.resolutionNote,
        resolutionOutcome: reconciliationIssues.resolutionOutcome,
      })
      .from(reconciliationIssues)
      .innerJoin(applications, eq(applications.id, reconciliationIssues.applicationId))
      .where(and(eq(reconciliationIssues.status, status ?? "open")))
      .orderBy(desc(reconciliationIssues.createdAt))
      .limit(200),
  );
  return rows.map((row) => ({ ...row, outcomes: outcomesFor(row.kind) }));
}

type IssueKind = (typeof reconciliationIssues.kind.enumValues)[number];
type Outcome = (typeof reconciliationIssues.resolutionOutcome.enumValues)[number];

/*
 * What staff may decide for each kind of issue. A refund issue holds the
 * application's payment until it is resolved, and the outcome says what
 * happens next (see ./hold.ts). A lost dispute may be recorded as a staff
 * reversal of the payment. Everything else is acknowledged.
 */
const REFUND_OUTCOMES: Outcome[] = [
  "payment_reopened",
  "fee_not_outstanding",
  "refer_to_admissions",
];
export function outcomesFor(kind: IssueKind): Outcome[] {
  if ((REFUND_REVIEW_KINDS as readonly string[]).includes(kind)) return REFUND_OUTCOMES;
  if (kind === "dispute_resolved") return ["acknowledged", "payment_reversed"];
  return ["acknowledged"];
}

export const resolveSchema = z.strictObject({
  issueId: id,
  /* What staff decided (outcomesFor the issue's kind). */
  outcome: z.enum(reconciliationIssues.resolutionOutcome.enumValues),
  /* What was done about it (a refund decision, a contact with the applicant...). */
  note: z.string().trim().min(3, "Say what was done about this issue.").max(1000),
});

/*
 * Records how staff dealt with an issue, with an outcome checked against
 * the records. Changes no money, application or enrolment: reopening
 * payment only lets the applicant pay what is owed, in a new payment
 * window.
 */
export async function resolveReconciliationIssue(ctx: AdminContext, input: unknown) {
  return adminTransaction(ctx, "academy.payments.manage", async (tx, actor) => {
    const values = parseInput(resolveSchema, input);
    const [issue] = await tx
      .select()
      .from(reconciliationIssues)
      .where(eq(reconciliationIssues.id, values.issueId))
      .for("update");
    if (!issue) throw notFound("Issue");
    if (issue.status !== "open") throw invalidTransition("Issue", issue.status, "resolved");
    if (!outcomesFor(issue.kind).includes(values.outcome)) {
      throw validationFailed(
        `This outcome doesn't apply to this issue. Choose one of: ${outcomesFor(issue.kind).join(", ")}.`,
        { field: "outcome", allowed: outcomesFor(issue.kind) },
      );
    }
    // Serialised with lapsing and checkout, which lock the application too.
    const [application] = await tx
      .select({
        id: applications.id,
        status: applications.status,
        redactedAt: applications.redactedAt,
        submittedAt: applications.submittedAt,
      })
      .from(applications)
      .where(eq(applications.id, issue.applicationId))
      .for("no key update");
    const [fee] = await tx
      .select({ status: feeObligations.status })
      .from(feeObligations)
      .where(
        and(
          eq(feeObligations.applicationId, issue.applicationId),
          eq(feeObligations.kind, "registration"),
          ne(feeObligations.status, "cancelled"),
        ),
      );
    const owed = fee?.status === "outstanding";

    if (values.outcome === "payment_reopened") {
      if (!owed) {
        throw conflict("The registration fee isn't owed, so there is nothing to pay.", {
          reason: "fee_not_outstanding",
        });
      }
      if (!PAYABLE_APPLICATION_STATUSES.includes(application.status) || application.redactedAt) {
        throw conflict(
          `This application (${application.status}) can't take payment. Refer it to admissions instead.`,
          { reason: "application_not_payable" },
        );
      }
    }
    if (values.outcome === "fee_not_outstanding" && owed) {
      throw conflict(
        "The registration fee is still owed. Reopen payment, waive the fee first, or refer the application to admissions.",
        { reason: "fee_outstanding" },
      );
    }
    if (values.outcome === "acknowledged" && issue.kind === "dispute_resolved") {
      // Paystack documents returning money for an accepted dispute (from the
      // merchant's balance when it is auto-accepted) but not that a Refund
      // record always follows, so the balance may still count money that is
      // gone. Acknowledging is allowed only when it can't: the dispute was
      // declined, the refund was applied in full, or the payment no longer
      // counts. Otherwise staff reverse the payment (payment_reversed), or
      // wait: the job keeps looking for the refund.
      const gap = issue.disputeId ? await disputeShortfall(tx, issue.disputeId) : 0;
      if (gap > 0) {
        throw conflict(
          'Paystack resolved this dispute without a declined outcome, and the money returned to the customer isn\'t recorded. Check with Paystack, or reverse the payment and record "Payment reversed".',
          { reason: "dispute_refund_missing", shortfallMinor: gap },
        );
      }
    }
    if (values.outcome === "payment_reversed") {
      const [payment] = issue.paymentId
        ? await tx
            .select({ status: payments.status })
            .from(payments)
            .where(eq(payments.id, issue.paymentId))
        : [];
      if (payment?.status !== "reversed") {
        throw conflict("Reverse the payment first, then record this outcome.", {
          reason: "payment_not_reversed",
        });
      }
    }

    const now = new Date();
    await tx
      .update(reconciliationIssues)
      .set({
        status: "resolved",
        resolvedAt: now,
        resolvedByAdminId: actor.adminUserId,
        resolutionNote: values.note,
        resolutionOutcome: values.outcome,
      })
      .where(eq(reconciliationIssues.id, issue.id));
    const hold = await paymentHold(tx, issue.applicationId);
    await recordAudit(tx, actor, {
      action: "reconciliation_issue.resolved",
      entityType: "reconciliation_issue",
      entityId: issue.id,
      data: {
        kind: issue.kind,
        outcome: values.outcome,
        applicationId: issue.applicationId,
        paymentId: issue.paymentId,
        refundId: issue.refundId,
        disputeId: issue.disputeId,
        paymentHold: hold.state,
        ...(hold.state === "reopened"
          ? {
              paymentDueAt: (await paymentDueAt(tx, application, hold)).toISOString(),
            }
          : {}),
      },
    });
    return {
      id: issue.id,
      status: "resolved" as const,
      outcome: values.outcome,
      paymentHold: hold.state,
    };
  });
}

export const reopenPaymentSchema = z.strictObject({
  applicationId: id,
  /* Why payment is being reopened (kept in the audit log). */
  reason: z.string().trim().min(3, "Say why payment is being reopened.").max(1000),
});

/*
 * Reopens an application's payment after a refund was referred to
 * admissions: the applicant may pay what is owed again, in a new payment
 * window starting now. Only for an application that can still take
 * payment, owes its registration fee and has no payment in progress.
 * Changes no admission or enrolment status.
 */
export async function reopenApplicationPayment(ctx: AdminContext, input: unknown) {
  return adminTransaction(ctx, "academy.payments.manage", async (tx, actor) => {
    const values = parseInput(reopenPaymentSchema, input);
    // Serialised with checkout, lapsing and issue resolution, which lock it too.
    const [application] = await tx
      .select({
        id: applications.id,
        status: applications.status,
        redactedAt: applications.redactedAt,
        submittedAt: applications.submittedAt,
      })
      .from(applications)
      .where(eq(applications.id, values.applicationId))
      .for("no key update");
    if (!application) throw notFound("Application");
    const before = await paymentHold(tx, application.id);
    if (before.state !== "admissions") {
      throw conflict(
        before.state === "review"
          ? "A refund issue is still open: resolve it instead."
          : before.state === "reopened"
            ? "Payment is already reopened."
            : "Payment can be reopened here only after a refund was referred to admissions.",
        { reason: before.state === "reopened" ? "already_reopened" : "not_referred" },
      );
    }
    if (!PAYABLE_APPLICATION_STATUSES.includes(application.status) || application.redactedAt) {
      throw conflict(`This application (${application.status}) can't take payment.`, {
        reason: "application_not_payable",
      });
    }
    const [fee] = await tx
      .select({ status: feeObligations.status })
      .from(feeObligations)
      .where(
        and(
          eq(feeObligations.applicationId, application.id),
          eq(feeObligations.kind, "registration"),
          ne(feeObligations.status, "cancelled"),
        ),
      );
    if (fee?.status !== "outstanding") {
      throw conflict("The registration fee isn't owed, so there is nothing to pay.", {
        reason: "fee_not_outstanding",
      });
    }
    const [inProgress] = await tx
      .select({ id: paymentAttempts.id })
      .from(paymentAttempts)
      .where(
        and(
          eq(paymentAttempts.applicationId, application.id),
          inArray(paymentAttempts.status, [...OPEN_ATTEMPT_STATUSES, "mismatch"]),
        ),
      )
      .limit(1);
    if (inProgress) {
      throw conflict("A payment for this application is still being confirmed or reviewed.", {
        reason: "payment_in_progress",
      });
    }
    const [reopening] = await tx
      .insert(paymentReopenings)
      .values({
        applicationId: application.id,
        reopenedByAdminId: actor.adminUserId,
        reason: values.reason,
      })
      .returning();
    const hold = await paymentHold(tx, application.id);
    const dueAt = (await paymentDueAt(tx, application, hold)).toISOString();
    await recordAudit(tx, actor, {
      action: "application.payment_reopened",
      entityType: "application",
      entityId: application.id,
      data: {
        reason: values.reason,
        reopeningId: reopening.id,
        paymentDueAt: dueAt,
        before: before.state,
      },
    });
    return { id: application.id, paymentHold: hold.state, paymentDueAt: dueAt };
  });
}

/* An application's refunds and disputes, newest first. */
export async function listApplicationRefunds(ctx: AdminContext, applicationId: unknown) {
  const key = parseInput(id, applicationId);
  return adminRead(ctx, "academy.payments.manage", async (db) => {
    const refunds = await db
      .select({
        id: paymentRefunds.id,
        paymentId: paymentRefunds.paymentId,
        providerRefundId: paymentRefunds.providerRefundId,
        amountMinor: paymentRefunds.amountMinor,
        currency: paymentRefunds.currency,
        status: paymentRefunds.status,
        providerStatus: paymentRefunds.providerStatus,
        refundedAt: paymentRefunds.refundedAt,
        appliedAt: paymentRefunds.appliedAt,
        lastCheckedAt: paymentRefunds.lastCheckedAt,
        createdAt: paymentRefunds.createdAt,
      })
      .from(paymentRefunds)
      .innerJoin(payments, eq(payments.id, paymentRefunds.paymentId))
      .where(eq(payments.applicationId, key))
      .orderBy(desc(paymentRefunds.createdAt));
    const disputes = await db
      .select({
        id: paymentDisputes.id,
        paymentId: paymentDisputes.paymentId,
        providerDisputeId: paymentDisputes.providerDisputeId,
        status: paymentDisputes.status,
        resolution: paymentDisputes.resolution,
        refundAmountMinor: paymentDisputes.refundAmountMinor,
        currency: paymentDisputes.currency,
        dueAt: paymentDisputes.dueAt,
        resolvedAt: paymentDisputes.resolvedAt,
        lastCheckedAt: paymentDisputes.lastCheckedAt,
        createdAt: paymentDisputes.createdAt,
      })
      .from(paymentDisputes)
      .innerJoin(payments, eq(payments.id, paymentDisputes.paymentId))
      .where(eq(payments.applicationId, key))
      .orderBy(desc(paymentDisputes.createdAt));
    return {
      payments: await paymentSummaries(db, key),
      hold: await holdView(db, key),
      refunds,
      disputes,
    };
  });
}

/*
 * Each payment's money at a glance: what was paid, what the provider has
 * refunded (applied) or is still refunding, what still counts, how much of
 * that is allocated to fees, and how many issues are open.
 */
async function paymentSummaries(db: Database, applicationId: string) {
  const rows = await db
    .select({
      id: payments.id,
      reference: payments.providerReference,
      method: payments.method,
      status: payments.status,
      amountMinor: payments.amountMinor,
      currency: payments.currency,
      receivedAt: payments.receivedAt,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(and(eq(payments.applicationId, applicationId), ne(payments.status, "pending")))
    .orderBy(desc(payments.createdAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const refunds = await db
    .select({
      paymentId: paymentRefunds.paymentId,
      amountMinor: paymentRefunds.amountMinor,
      status: paymentRefunds.status,
      appliedAt: paymentRefunds.appliedAt,
    })
    .from(paymentRefunds)
    .where(inArray(paymentRefunds.paymentId, ids));
  const allocations = await db
    .select({
      paymentId: paymentAllocations.paymentId,
      amountMinor: paymentAllocations.amountMinor,
    })
    .from(paymentAllocations)
    .where(and(inArray(paymentAllocations.paymentId, ids), isNull(paymentAllocations.reversedAt)));
  const issues = await db
    .select({ paymentId: reconciliationIssues.paymentId })
    .from(reconciliationIssues)
    .where(
      and(inArray(reconciliationIssues.paymentId, ids), eq(reconciliationIssues.status, "open")),
    );
  const sum = <T extends { amountMinor: number }>(list: T[]) =>
    list.reduce((total, item) => total + item.amountMinor, 0);
  return rows.map((payment) => {
    const mine = refunds.filter((r) => r.paymentId === payment.id);
    const refundedMinor = sum(mine.filter((r) => r.appliedAt !== null));
    const pendingRefundMinor = sum(
      mine.filter((r) => (OPEN_REFUND_STATUSES as readonly string[]).includes(r.status)),
    );
    const counts = payment.status === "confirmed";
    const remainingMinor = counts ? payment.amountMinor - refundedMinor : 0;
    const allocatedMinor = sum(allocations.filter((a) => a.paymentId === payment.id));
    return {
      ...payment,
      refundedMinor,
      pendingRefundMinor,
      /* What still counts as paid: 0 once refunded in full or reversed by staff. */
      remainingMinor,
      allocatedMinor,
      unallocatedMinor: counts ? remainingMinor - allocatedMinor : 0,
      openIssues: issues.filter((i) => i.paymentId === payment.id).length,
    };
  });
}

/* The application's payment hold after a refund, as staff should see it. */
async function holdView(db: Database, applicationId: string) {
  const hold = await paymentHold(db, applicationId);
  if (hold.state !== "reopened") return { state: hold.state, paymentDueAt: null };
  const [application] = await db
    .select({ id: applications.id, submittedAt: applications.submittedAt })
    .from(applications)
    .where(eq(applications.id, applicationId));
  return {
    state: hold.state,
    paymentDueAt: (await paymentDueAt(db, application, hold)).toISOString(),
  };
}

/*
 * "Check refunds and disputes with Paystack" for an application: looks up
 * the refunds and known disputes of each of its online payments now and
 * records what Paystack reports. Reads from Paystack only; there is no way
 * to start a refund here.
 */
export async function checkApplicationRefunds(
  ctx: AdminContext,
  paystack: PaystackVerifier | null,
  applicationId: unknown,
) {
  const key = parseInput(id, applicationId);
  return adminRead(ctx, "academy.payments.manage", async (db) => {
    if (!paystack) {
      throw new AppError("unavailable", "Paystack is not configured on this server.");
    }
    const [application] = await db
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, key));
    if (!application) throw notFound("Application");
    const rows = await db
      .select({ payment: payments, mode: paymentAttempts.mode })
      .from(payments)
      .innerJoin(paymentAttempts, eq(paymentAttempts.id, payments.paymentAttemptId))
      .where(and(eq(payments.applicationId, key), eq(payments.provider, "paystack")));
    const own = rows.filter((r) => r.mode === paystack.mode);
    if (rows.length > 0 && own.length === 0) {
      throw conflict(
        `These payments were made in ${rows[0].mode} mode; the server is in ${paystack.mode} mode.`,
      );
    }
    const result = { payments: own.length, refunds: 0, disputes: 0 };
    try {
      for (const { payment } of own) {
        const checked = await checkPaymentWithProvider(db, paystack, payment);
        result.refunds += checked.refunds;
        result.disputes += checked.disputes;
      }
    } catch (error) {
      if (!(error instanceof PaystackError)) throw error;
      throw new AppError(
        "unavailable",
        "Paystack could not be reached. Nothing was changed; try again shortly.",
      );
    }
    await db.transaction((tx) =>
      recordAudit(tx, ctx.actor!, {
        action: "application.payments_checked",
        entityType: "application",
        entityId: key,
        data: result,
      }),
    );
    return { id: key, ...result };
  });
}
