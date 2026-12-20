import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { id, optionalText, parseInput } from "@/shared/validation";
import { recordAudit } from "@/modules/audit/record";
import {
  auditEvents,
  feeObligations,
  paymentAllocations,
  paymentDisputes,
  paymentRefunds,
  payments,
  reconciliationIssues,
} from "@/database/schema";
import { conflict, invalidTransition, notFound, validationFailed } from "@/shared/errors";
import { parseAmountToMinor } from "@/shared/money";

import { applicationBalance } from "@/modules/finance/obligations";

/*
 * Staff corrections to recorded money. Money itself is recorded only by
 * verified online payment (src/modules/payments): there is no manual
 * "record" or "mark as paid" here.
 */

export const reverseSchema = z.strictObject({ paymentId: id, reason: optionalText });

/*
 * Reverses a confirmed payment (a bounced transfer, a recording mistake, a
 * chargeback Paystack did not report as a refund). Its allocations are
 * marked reversed, never deleted, and fees it had settled become
 * outstanding again. After a partial refund only what the refund left is
 * reversed: the refunded part was already taken off when the refund was
 * applied, and a refund completing later changes no balance.
 */
export async function reversePayment(ctx: AdminContext, input: unknown) {
  const values = parseInput(reverseSchema, input);
  return adminTransaction(ctx, "academy.payments.manage", async (tx, actor) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, values.paymentId))
      .for("update");
    if (!payment) throw notFound("Payment");
    if (payment.status !== "confirmed") {
      throw invalidTransition("Payment", payment.status, "reversed");
    }
    const live = await tx
      .select()
      .from(paymentAllocations)
      .where(
        and(eq(paymentAllocations.paymentId, payment.id), isNull(paymentAllocations.reversedAt)),
      );
    const [{ refunded }] = await tx
      .select({ refunded: sql<string>`coalesce(sum(${paymentRefunds.amountMinor}), 0)` })
      .from(paymentRefunds)
      .where(and(eq(paymentRefunds.paymentId, payment.id), isNotNull(paymentRefunds.appliedAt)));
    const refundedMinor = Number(refunded);
    const now = new Date();
    await tx.update(payments).set({ status: "reversed" }).where(eq(payments.id, payment.id));
    for (const allocation of live) {
      await tx
        .update(paymentAllocations)
        .set({ reversedAt: now })
        .where(eq(paymentAllocations.id, allocation.id));
      await tx
        .update(feeObligations)
        .set({ status: "outstanding" })
        .where(
          and(eq(feeObligations.id, allocation.obligationId), eq(feeObligations.status, "settled")),
        );
    }
    await recordAudit(tx, actor, {
      action: "payment.reversed",
      entityType: "payment",
      entityId: payment.id,
      data: {
        reason: values.reason,
        reversedAllocations: live.length,
        amountMinor: payment.amountMinor,
        refundedMinor,
        reversedMinor: payment.amountMinor - refundedMinor,
        currency: payment.currency,
      },
    });
  });
}

export const allocateSchema = z.strictObject({
  paymentId: id,
  obligationId: id,
  /* Major units, e.g. "4,999.50". */
  amount: z.string().trim().min(1).max(20),
  /* Why (kept on the allocation and in the audit log). */
  reason: z.string().trim().min(3, "Say why this money is being allocated.").max(1000),
  /* One per staff request: a retried request returns the first result and changes nothing. */
  requestKey: z.uuid(),
});

/*
 * Allocates a confirmed payment's unallocated money (for example a
 * duplicate payment) to an outstanding fee of the same application. Never
 * automatic: staff choose the fee and amount and give a reason.
 *
 * Refused for money that is not available: a payment that is not
 * confirmed (refunded, reversed, failed), one with a refund still in
 * progress, an open dispute or a refund that did not match it; more than
 * the payment has unallocated; more than the fee still owes; another
 * application's fee; another currency. The payment and fee are locked, so
 * concurrent requests queue, and the request key makes a retry harmless.
 * An existing allocation of this payment to the fee is reversed (kept) and
 * replaced by one for the combined amount.
 */
/* 499950 -> "4,999.50", as staff type and read amounts. */
const grouped = (minor: number) =>
  (minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function allocateUnallocatedPayment(ctx: AdminContext, input: unknown) {
  const values = parseInput(allocateSchema, input);
  let amountMinor: number;
  try {
    amountMinor = parseAmountToMinor(values.amount);
  } catch {
    throw validationFailed("Enter the amount as a number, for example 4,999 or 4999.50.");
  }
  if (amountMinor <= 0) throw validationFailed("Enter an amount above zero.");
  return adminTransaction(ctx, "academy.payments.manage", async (tx, actor) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, values.paymentId))
      .for("update");
    if (!payment) throw notFound("Payment");

    // A retried request: the same key already made an allocation.
    const [earlier] = await tx
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.requestKey, values.requestKey));
    if (earlier) {
      // The amount this request added (the row may combine it with an earlier one).
      const [record] = await tx
        .select({ data: auditEvents.data })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "payment.allocated"),
            eq(auditEvents.entityId, payment.id),
            sql`${auditEvents.data}->>'allocationId' = ${earlier.id}`,
          ),
        );
      const added = (record?.data as { amountMinor?: number } | undefined)?.amountMinor;
      if (
        earlier.paymentId !== payment.id ||
        earlier.obligationId !== values.obligationId ||
        earlier.reason !== values.reason ||
        added !== amountMinor
      ) {
        throw conflict("This request key was already used for a different allocation.", {
          reason: "request_key_reused",
        });
      }
      return {
        allocationId: earlier.id,
        amountMinor,
        allocatedMinor: earlier.amountMinor,
        replayed: true,
      };
    }

    if (payment.status !== "confirmed") {
      throw conflict(`This payment is ${payment.status}; only confirmed money can be allocated.`, {
        reason: "payment_not_eligible",
      });
    }
    const [refunding] = await tx
      .select({ id: paymentRefunds.id })
      .from(paymentRefunds)
      .where(
        and(
          eq(paymentRefunds.paymentId, payment.id),
          inArray(paymentRefunds.status, ["pending", "processing", "needs_attention"]),
        ),
      )
      .limit(1);
    if (refunding) {
      throw conflict("A refund of this payment is still in progress.", {
        reason: "refund_in_progress",
      });
    }
    const [disputed] = await tx
      .select({ id: paymentDisputes.id })
      .from(paymentDisputes)
      .where(and(eq(paymentDisputes.paymentId, payment.id), isNull(paymentDisputes.resolvedAt)))
      .limit(1);
    if (disputed) {
      throw conflict("This payment is disputed.", { reason: "dispute_open" });
    }
    const [unmatched] = await tx
      .select({ id: reconciliationIssues.id })
      .from(reconciliationIssues)
      .where(
        and(
          eq(reconciliationIssues.paymentId, payment.id),
          eq(reconciliationIssues.status, "open"),
          inArray(reconciliationIssues.kind, ["refund_unmatched", "dispute_resolved"]),
        ),
      )
      .limit(1);
    if (unmatched) {
      throw conflict("Resolve this payment's open refund or dispute issue first.", {
        reason: "payment_under_review",
      });
    }

    const [obligation] = await tx
      .select()
      .from(feeObligations)
      .where(eq(feeObligations.id, values.obligationId))
      .for("update");
    if (!obligation || obligation.applicationId !== payment.applicationId) {
      // Never another application's (or applicant's) fee.
      throw notFound("Fee on this application");
    }
    if (obligation.status !== "outstanding") {
      throw conflict(`This fee is ${obligation.status}.`, { reason: "fee_not_outstanding" });
    }
    if (obligation.currency !== payment.currency) {
      throw conflict("The payment and the fee are in different currencies.", {
        reason: "currency",
      });
    }

    const sumOf = (rows: { amountMinor: number }[]) => rows.reduce((t, r) => t + r.amountMinor, 0);
    const own = await tx
      .select()
      .from(paymentAllocations)
      .where(
        and(eq(paymentAllocations.paymentId, payment.id), isNull(paymentAllocations.reversedAt)),
      );
    const [{ refunded }] = await tx
      .select({ refunded: sql<string>`coalesce(sum(${paymentRefunds.amountMinor}), 0)` })
      .from(paymentRefunds)
      .where(and(eq(paymentRefunds.paymentId, payment.id), isNotNull(paymentRefunds.appliedAt)));
    const availableMinor = payment.amountMinor - Number(refunded) - sumOf(own);
    const onFee = await tx
      .select()
      .from(paymentAllocations)
      .where(
        and(
          eq(paymentAllocations.obligationId, obligation.id),
          isNull(paymentAllocations.reversedAt),
        ),
      );
    const dueMinor = obligation.amountMinor - sumOf(onFee);
    if (amountMinor > availableMinor) {
      throw conflict(
        `Only ${payment.currency} ${grouped(availableMinor)} of this payment is unallocated.`,
        {
          reason: "exceeds_available",
          availableMinor,
        },
      );
    }
    if (amountMinor > dueMinor) {
      throw conflict(`This fee only has ${obligation.currency} ${grouped(dueMinor)} left to pay.`, {
        reason: "exceeds_due",
        dueMinor,
      });
    }

    const now = new Date();
    const existing = own.find((a) => a.obligationId === obligation.id);
    if (existing) {
      await tx
        .update(paymentAllocations)
        .set({ reversedAt: now })
        .where(eq(paymentAllocations.id, existing.id));
    }
    const [allocation] = await tx
      .insert(paymentAllocations)
      .values({
        paymentId: payment.id,
        obligationId: obligation.id,
        amountMinor: amountMinor + (existing?.amountMinor ?? 0),
        allocatedByAdminId: actor.adminUserId,
        reason: values.reason,
        requestKey: values.requestKey,
        createdAt: now,
      })
      .returning();
    const settled = amountMinor === dueMinor;
    if (settled) {
      await tx
        .update(feeObligations)
        .set({ status: "settled" })
        .where(eq(feeObligations.id, obligation.id));
    }
    await recordAudit(tx, actor, {
      action: "payment.allocated",
      entityType: "payment",
      entityId: payment.id,
      data: {
        allocationId: allocation.id,
        replacedAllocationId: existing?.id ?? null,
        obligationId: obligation.id,
        feeKind: obligation.kind,
        amountMinor,
        currency: payment.currency,
        availableBeforeMinor: availableMinor,
        dueBeforeMinor: dueMinor,
        feeSettled: settled,
        reason: values.reason,
      },
    });
    return {
      allocationId: allocation.id,
      amountMinor,
      allocatedMinor: allocation.amountMinor,
      replayed: false,
    };
  });
}

export const waiveSchema = z.strictObject({ obligationId: id, reason: optionalText });

/* Waives a fee nothing has been paid towards. Requires academy.fees.manage. */
export async function waiveObligation(ctx: AdminContext, input: unknown) {
  const values = parseInput(waiveSchema, input);
  return adminTransaction(ctx, "academy.fees.manage", async (tx, actor) => {
    const [obligation] = await tx
      .select()
      .from(feeObligations)
      .where(eq(feeObligations.id, values.obligationId))
      .for("update");
    if (!obligation) throw notFound("Fee");
    if (obligation.status !== "outstanding") {
      throw invalidTransition("Fee", obligation.status, "waived");
    }
    const [paid] = await tx
      .select({ id: paymentAllocations.id })
      .from(paymentAllocations)
      .where(
        and(
          eq(paymentAllocations.obligationId, obligation.id),
          isNull(paymentAllocations.reversedAt),
        ),
      )
      .limit(1);
    if (paid) throw conflict("Payments have been made towards this fee; it cannot be waived.");
    await tx
      .update(feeObligations)
      .set({ status: "waived" })
      .where(eq(feeObligations.id, obligation.id));
    await recordAudit(tx, actor, {
      action: "fee_obligation.waived",
      entityType: "fee_obligation",
      entityId: obligation.id,
      data: {
        reason: values.reason,
        amountMinor: obligation.amountMinor,
        currency: obligation.currency,
      },
    });
  });
}

/* What an application owes and has paid. */
export async function getApplicationBalance(ctx: AdminContext, applicationId: unknown) {
  const key = parseInput(id, applicationId);
  return adminRead(ctx, "academy.payments.manage", (db) => applicationBalance(db, key));
}
