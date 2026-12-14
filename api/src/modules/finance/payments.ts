import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { id, optionalText, parseInput } from "@/shared/validation";
import { recordAudit } from "@/modules/audit/record";
import { feeObligations, paymentAllocations, payments } from "@/database/schema";
import { conflict, invalidTransition, notFound } from "@/shared/errors";

import { applicationBalance } from "@/modules/finance/obligations";

/*
 * Staff corrections to recorded money. Money itself is recorded only by
 * verified online payment (src/modules/payments): there is no manual
 * "record" or "mark as paid" here.
 */

export const reverseSchema = z.strictObject({ paymentId: id, reason: optionalText });

/*
 * Reverses a confirmed payment (a bounced transfer, a recording mistake).
 * Its allocations are marked reversed, never deleted, and fees it had
 * settled become outstanding again.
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
      data: { reason: values.reason, reversedAllocations: live.length },
    });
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
