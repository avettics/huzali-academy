import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import {
  applications,
  feeObligations,
  paymentAttempts,
  reconciliationIssues,
} from "@/database/schema";
import { recordAudit } from "@/modules/audit/record";
import { invalidTransition, notFound } from "@/shared/errors";
import { id, parseInput } from "@/shared/validation";

import { recheckAttempt } from "./online";
import type { PaystackClient } from "./paystack";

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
  return adminRead(ctx, "academy.payments.manage", (db) =>
    db
      .select({
        ...attemptColumns,
        applicationId: paymentAttempts.applicationId,
        applicationReference: applications.reference,
        /* What the payment is for: the kind of fee it pays. */
        purpose: feeObligations.kind,
      })
      .from(paymentAttempts)
      .innerJoin(applications, eq(applications.id, paymentAttempts.applicationId))
      .innerJoin(feeObligations, eq(feeObligations.id, paymentAttempts.obligationId))
      .where(status ? eq(paymentAttempts.status, status) : undefined)
      .orderBy(desc(paymentAttempts.createdAt))
      .limit(200),
  );
}

/* "Re-check with Paystack": verifies the attempt now and records the answer. */
export async function recheckPaymentAttempt(
  ctx: AdminContext,
  paystack: PaystackClient | null,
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
  return adminRead(ctx, "academy.payments.manage", (db) =>
    db
      .select({
        id: reconciliationIssues.id,
        kind: reconciliationIssues.kind,
        status: reconciliationIssues.status,
        applicationId: reconciliationIssues.applicationId,
        applicationReference: applications.reference,
        paymentAttemptId: reconciliationIssues.paymentAttemptId,
        paymentId: reconciliationIssues.paymentId,
        details: reconciliationIssues.details,
        createdAt: reconciliationIssues.createdAt,
        resolvedAt: reconciliationIssues.resolvedAt,
        resolutionNote: reconciliationIssues.resolutionNote,
      })
      .from(reconciliationIssues)
      .innerJoin(applications, eq(applications.id, reconciliationIssues.applicationId))
      .where(and(eq(reconciliationIssues.status, status ?? "open")))
      .orderBy(desc(reconciliationIssues.createdAt))
      .limit(200),
  );
}

export const resolveSchema = z.strictObject({
  issueId: id,
  /* What was done about it (a refund decision, a contact with the applicant...). */
  note: z.string().trim().min(3, "Say what was done about this issue.").max(1000),
});

/* Records that staff dealt with an issue. Changes no money. */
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
    await tx
      .update(reconciliationIssues)
      .set({
        status: "resolved",
        resolvedAt: new Date(),
        resolvedByAdminId: actor.adminUserId,
        resolutionNote: values.note,
      })
      .where(eq(reconciliationIssues.id, issue.id));
    await recordAudit(tx, actor, {
      action: "reconciliation_issue.resolved",
      entityType: "reconciliation_issue",
      entityId: issue.id,
      data: { kind: issue.kind },
    });
    return { id: issue.id, status: "resolved" as const };
  });
}
