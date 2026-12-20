import { and, desc, inArray } from "drizzle-orm";

import { paymentReopenings, reconciliationIssues } from "@/database/schema";
import type { Database } from "@/database/types";

/*
 * Whether an application's payment is held after a refund, and why.
 *
 * A refund issue (a processed refund, or one that did not fit the payment)
 * holds the application's payment until staff resolve it with an outcome:
 *   - while it is open: "review". The applicant cannot pay, and the
 *     application is never lapsed: the decision is staff's.
 *   - payment_reopened: the applicant may pay what is owed, in a new
 *     payment window starting at the resolution; after that window the
 *     usual lapsing applies again.
 *   - refer_to_admissions: the application's future is an admissions
 *     decision (accept with a waiver, reject, withdraw). The applicant
 *     cannot pay and it is never lapsed automatically.
 *   - fee_not_outstanding: nothing is owed; no hold.
 * After a referral, staff may reopen payment with a reason
 * (payment_reopenings), which starts a new payment window like
 * payment_reopened. The most recent decision decides. Applications and enrolments are never
 * changed here.
 */
export const REFUND_REVIEW_KINDS = ["provider_reversed", "refund_unmatched"] as const;

export type PaymentHold =
  | { state: "none" }
  | { state: "review" }
  | { state: "admissions"; decidedAt: Date }
  | { state: "reopened"; reopenedAt: Date };

/* Whether the hold stops the applicant paying and the application lapsing. */
export const holdBlocksPayment = (hold: PaymentHold) =>
  hold.state === "review" || hold.state === "admissions";

export async function paymentHolds(db: Database, applicationIds: string[]) {
  const result = new Map<string, PaymentHold>();
  if (!applicationIds.length) return result;
  const issues = await db
    .select({
      applicationId: reconciliationIssues.applicationId,
      status: reconciliationIssues.status,
      outcome: reconciliationIssues.resolutionOutcome,
      resolvedAt: reconciliationIssues.resolvedAt,
    })
    .from(reconciliationIssues)
    .where(
      and(
        inArray(reconciliationIssues.applicationId, applicationIds),
        inArray(reconciliationIssues.kind, [...REFUND_REVIEW_KINDS]),
      ),
    )
    .orderBy(desc(reconciliationIssues.resolvedAt));
  const reopenings = await db
    .select({
      applicationId: paymentReopenings.applicationId,
      createdAt: paymentReopenings.createdAt,
    })
    .from(paymentReopenings)
    .where(inArray(paymentReopenings.applicationId, applicationIds))
    .orderBy(desc(paymentReopenings.createdAt));
  for (const id of applicationIds) {
    const mine = issues.filter((i) => i.applicationId === id);
    if (mine.some((i) => i.status === "open")) {
      result.set(id, { state: "review" });
      continue;
    }
    const decided = mine.filter((i) => i.resolvedAt !== null);
    const latest = decided[0];
    const reopening = reopenings.find((r) => r.applicationId === id);
    if (reopening && (!latest || reopening.createdAt > latest.resolvedAt!)) {
      result.set(id, { state: "reopened", reopenedAt: reopening.createdAt });
      continue;
    }
    if (latest?.outcome === "refer_to_admissions") {
      result.set(id, { state: "admissions", decidedAt: latest.resolvedAt! });
      continue;
    }
    result.set(
      id,
      latest?.outcome === "payment_reopened"
        ? { state: "reopened", reopenedAt: latest.resolvedAt! }
        : { state: "none" },
    );
  }
  return result;
}

export async function paymentHold(db: Database, applicationId: string): Promise<PaymentHold> {
  return (await paymentHolds(db, [applicationId])).get(applicationId) ?? { state: "none" };
}
