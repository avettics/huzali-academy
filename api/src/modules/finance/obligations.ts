import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { activeFee } from "@/modules/academy/offering-availability";
import { feeObligations, paymentAllocations, paymentRefunds, payments } from "@/database/schema";
import type { Database } from "@/database/types";

/*
 * Charges an application the offering's current fee of a kind, copying the
 * amount so later fee changes never alter it. Does nothing when no fee of
 * that kind is set yet, or when it was already charged.
 */
export async function chargeFee(
  tx: Database,
  application: { id: string; offeringId: string },
  intakeId: string,
  kind: "registration" | "tuition",
) {
  const fee = await activeFee(tx, intakeId, application.offeringId, kind);
  if (!fee) return null;
  const [obligation] = await tx
    .insert(feeObligations)
    .values({
      applicationId: application.id,
      feeDefinitionId: fee.id,
      kind,
      amountMinor: fee.amountMinor,
      currency: fee.currency,
    })
    .onConflictDoNothing()
    .returning();
  return obligation ?? null;
}

/* Sum of live (unreversed) allocations per obligation. */
async function allocatedByObligation(tx: Database, obligationIds: string[]) {
  const totals = new Map<string, number>();
  if (obligationIds.length === 0) return totals;
  const rows = await tx
    .select({
      obligationId: paymentAllocations.obligationId,
      total: sql<string>`sum(${paymentAllocations.amountMinor})`,
    })
    .from(paymentAllocations)
    .where(
      and(
        inArray(paymentAllocations.obligationId, obligationIds),
        isNull(paymentAllocations.reversedAt),
      ),
    )
    .groupBy(paymentAllocations.obligationId);
  for (const row of rows) totals.set(row.obligationId, Number(row.total));
  return totals;
}

/*
 * What is still owed on a fee: its amount less live allocations. A fee paid
 * and then partly refunded owes only the refunded part.
 */
export async function amountDue(
  tx: Database,
  obligation: { id: string; amountMinor: number; status: string },
) {
  if (obligation.status !== "outstanding") return 0;
  const paid = (await allocatedByObligation(tx, [obligation.id])).get(obligation.id) ?? 0;
  return Math.max(0, obligation.amountMinor - paid);
}

/* Refunds applied to each payment (processed by the provider and reconciled). */
async function refundedByPayment(tx: Database, paymentIds: string[]) {
  const totals = new Map<string, number>();
  if (paymentIds.length === 0) return totals;
  const rows = await tx
    .select({
      paymentId: paymentRefunds.paymentId,
      total: sql<string>`sum(${paymentRefunds.amountMinor})`,
    })
    .from(paymentRefunds)
    .where(and(inArray(paymentRefunds.paymentId, paymentIds), isNotNull(paymentRefunds.appliedAt)))
    .groupBy(paymentRefunds.paymentId);
  for (const row of rows) totals.set(row.paymentId, Number(row.total));
  return totals;
}

/*
 * What an application owes and has paid. Amounts are minor units, per
 * currency. "credit" is confirmed money, less refunds, not yet allocated to
 * any fee; "refunded" is what the provider has refunded of confirmed or
 * refunded payments.
 */
export async function applicationBalance(tx: Database, applicationId: string) {
  const obligations = await tx
    .select()
    .from(feeObligations)
    .where(eq(feeObligations.applicationId, applicationId))
    .orderBy(asc(feeObligations.createdAt));
  const allocated = await allocatedByObligation(
    tx,
    obligations.map((o) => o.id),
  );
  const confirmed = await tx
    .select({
      id: payments.id,
      amountMinor: payments.amountMinor,
      currency: payments.currency,
    })
    .from(payments)
    .where(and(eq(payments.applicationId, applicationId), eq(payments.status, "confirmed")));
  const refundedPayments = await tx
    .select({ id: payments.id, currency: payments.currency })
    .from(payments)
    .where(
      and(
        eq(payments.applicationId, applicationId),
        inArray(payments.status, ["confirmed", "refunded", "reversed"]),
      ),
    );
  const refunded = await refundedByPayment(
    tx,
    refundedPayments.map((p) => p.id),
  );
  const paymentAllocated = new Map<string, number>();
  if (confirmed.length) {
    const rows = await tx
      .select({
        paymentId: paymentAllocations.paymentId,
        total: sql<string>`sum(${paymentAllocations.amountMinor})`,
      })
      .from(paymentAllocations)
      .where(
        and(
          inArray(
            paymentAllocations.paymentId,
            confirmed.map((p) => p.id),
          ),
          isNull(paymentAllocations.reversedAt),
        ),
      )
      .groupBy(paymentAllocations.paymentId);
    for (const row of rows) paymentAllocated.set(row.paymentId, Number(row.total));
  }

  const lines = obligations.map((o) => {
    const paid = allocated.get(o.id) ?? 0;
    return {
      id: o.id,
      kind: o.kind,
      currency: o.currency,
      status: o.status,
      amountMinor: o.amountMinor,
      paidMinor: paid,
      outstandingMinor: o.status === "outstanding" ? o.amountMinor - paid : 0,
    };
  });
  const totals: Record<
    string,
    { outstandingMinor: number; creditMinor: number; refundedMinor: number }
  > = {};
  const total = (currency: string) =>
    (totals[currency] ??= { outstandingMinor: 0, creditMinor: 0, refundedMinor: 0 });
  for (const line of lines) total(line.currency).outstandingMinor += line.outstandingMinor;
  for (const payment of confirmed) {
    total(payment.currency).creditMinor +=
      payment.amountMinor -
      (refunded.get(payment.id) ?? 0) -
      (paymentAllocated.get(payment.id) ?? 0);
  }
  for (const payment of refundedPayments) {
    const amount = refunded.get(payment.id);
    if (amount) total(payment.currency).refundedMinor += amount;
  }
  return { obligations: lines, totals };
}

/*
 * Spreads a confirmed payment's unallocated amount, less refunds applied to
 * it, over the application's outstanding fees in the same currency:
 * registration first, then oldest.
 * Fully paid fees become settled. Runs inside the caller's transaction; the
 * database trigger re-checks every allocation under lock.
 */
export async function allocatePayment(tx: Database, paymentId: string) {
  const [payment] = await tx
    .select()
    .from(payments)
    .where(eq(payments.id, paymentId))
    .for("update");
  if (!payment || payment.status !== "confirmed") return [];
  const [{ used }] = await tx
    .select({
      used: sql<string>`coalesce(sum(${paymentAllocations.amountMinor}), 0)`,
    })
    .from(paymentAllocations)
    .where(
      and(eq(paymentAllocations.paymentId, payment.id), isNull(paymentAllocations.reversedAt)),
    );
  const refundedMinor = (await refundedByPayment(tx, [payment.id])).get(payment.id) ?? 0;
  let remaining = payment.amountMinor - refundedMinor - Number(used);

  const outstanding = await tx
    .select()
    .from(feeObligations)
    .where(
      and(
        eq(feeObligations.applicationId, payment.applicationId),
        eq(feeObligations.status, "outstanding"),
        eq(feeObligations.currency, payment.currency),
      ),
    )
    .orderBy(
      sql`CASE ${feeObligations.kind} WHEN 'registration' THEN 0 ELSE 1 END`,
      asc(feeObligations.createdAt),
    )
    .for("update");
  const paid = await allocatedByObligation(
    tx,
    outstanding.map((o) => o.id),
  );

  const made: { obligationId: string; amountMinor: number }[] = [];
  for (const obligation of outstanding) {
    if (remaining <= 0) break;
    const due = obligation.amountMinor - (paid.get(obligation.id) ?? 0);
    if (due <= 0) continue;
    const amount = Math.min(due, remaining);
    // This payment cannot already hold an allocation to this fee: it would
    // have been used up on it first. The unique key enforces that.
    await tx.insert(paymentAllocations).values({
      paymentId: payment.id,
      obligationId: obligation.id,
      amountMinor: amount,
    });
    remaining -= amount;
    made.push({ obligationId: obligation.id, amountMinor: amount });
    if (amount === due) {
      await tx
        .update(feeObligations)
        .set({ status: "settled" })
        .where(eq(feeObligations.id, obligation.id));
    }
  }
  return made;
}
