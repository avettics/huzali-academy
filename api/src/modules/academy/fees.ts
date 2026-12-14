import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { recordAudit } from "@/modules/audit/record";
import { feeDefinitions, intakeOfferings } from "@/database/schema";
import { conflict, notFound, validationFailed } from "@/shared/errors";
import { formatMinor, parseAmountToMinor } from "@/shared/money";

import { adminTransaction, type AdminContext } from "@/auth/admin-context";
import { lockConfigurableIntake } from "@/modules/academy/intakes";
import { id, parseInput } from "@/shared/validation";

export const feeSchema = z.strictObject({
  intakeId: id,
  /* Omit for a fee that applies to every programme in the intake. */
  offeringId: id.nullable().default(null),
  kind: z.enum(["registration", "tuition"]),
  /* Major units as a string, e.g. "9,999" or "9999.00". */
  amount: z.string().trim().min(1).max(20),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/)
    .default("KES"),
});

/*
 * Sets a fee. The current fee is never edited: it is marked superseded and a
 * new one replaces it, so obligations already charged keep their amount.
 * Fee changes for one intake are serialised by locking the intake row.
 */
export async function setFee(ctx: AdminContext, input: unknown) {
  const values = parseInput(feeSchema, input);
  let amountMinor: number;
  try {
    amountMinor = parseAmountToMinor(values.amount);
  } catch {
    throw validationFailed("Enter the amount as a number, for example 9,999 or 9999.00.");
  }
  return adminTransaction(ctx, "academy.fees.manage", async (tx, actor) => {
    await lockConfigurableIntake(tx, values.intakeId);
    if (values.offeringId) {
      const [offering] = await tx
        .select({ id: intakeOfferings.id })
        .from(intakeOfferings)
        .where(
          and(
            eq(intakeOfferings.id, values.offeringId),
            eq(intakeOfferings.intakeId, values.intakeId),
          ),
        );
      if (!offering) throw notFound("Programme offering in this intake");
    }
    const scope = and(
      eq(feeDefinitions.intakeId, values.intakeId),
      values.offeringId
        ? eq(feeDefinitions.offeringId, values.offeringId)
        : isNull(feeDefinitions.offeringId),
      eq(feeDefinitions.kind, values.kind),
      eq(feeDefinitions.status, "active"),
    );
    const [current] = await tx.select().from(feeDefinitions).where(scope).for("update");
    if (current && current.amountMinor === amountMinor && current.currency === values.currency)
      return current;

    if (current) {
      await tx
        .update(feeDefinitions)
        .set({ status: "superseded", endedAt: new Date() })
        .where(eq(feeDefinitions.id, current.id));
    }
    const [row] = await tx
      .insert(feeDefinitions)
      .values({
        intakeId: values.intakeId,
        offeringId: values.offeringId,
        kind: values.kind,
        amountMinor,
        currency: values.currency,
        replacesId: current?.id ?? null,
      })
      .returning();
    await recordAudit(tx, actor, {
      action: "fee.set",
      entityType: "intake",
      entityId: values.intakeId,
      data: {
        feeId: row.id,
        kind: values.kind,
        offeringId: values.offeringId,
        currency: values.currency,
        amount: formatMinor(amountMinor),
        previousFeeId: current?.id ?? null,
        previousAmount: current ? formatMinor(current.amountMinor) : null,
      },
    });
    return row;
  });
}

/* Withdraws an active fee, returning that fee kind to "not yet determined". */
export async function withdrawFee(ctx: AdminContext, feeId: string) {
  return adminTransaction(ctx, "academy.fees.manage", async (tx, actor) => {
    const [fee] = await tx.select().from(feeDefinitions).where(eq(feeDefinitions.id, feeId));
    if (!fee) throw notFound("Fee");
    await lockConfigurableIntake(tx, fee.intakeId);
    const [locked] = await tx
      .select()
      .from(feeDefinitions)
      .where(eq(feeDefinitions.id, feeId))
      .for("update");
    if (locked.status !== "active") throw conflict("Only an active fee can be withdrawn.");
    const [row] = await tx
      .update(feeDefinitions)
      .set({ status: "withdrawn", endedAt: new Date() })
      .where(eq(feeDefinitions.id, feeId))
      .returning();
    await recordAudit(tx, actor, {
      action: "fee.withdrawn",
      entityType: "intake",
      entityId: fee.intakeId,
      data: { feeId, kind: fee.kind, offeringId: fee.offeringId },
    });
    return row;
  });
}
