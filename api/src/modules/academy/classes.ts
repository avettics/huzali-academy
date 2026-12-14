import { eq } from "drizzle-orm";
import { z } from "zod";

import { recordAudit } from "@/modules/audit/record";
import { intakeOfferings, trainingClasses } from "@/database/schema";
import type { Database } from "@/database/types";
import { conflict, invalidTransition, notFound, validationFailed } from "@/shared/errors";

import { adminTransaction, type AdminContext } from "@/auth/admin-context";
import { lockConfigurableIntake } from "@/modules/academy/intakes";
import { calendarDate, capacity, name, optionalText, parseInput } from "@/shared/validation";

type ClassStatus = (typeof trainingClasses.$inferSelect)["status"];

export const classFields = {
  name,
  capacity: capacity.nullable(),
  startsOn: calendarDate.nullable(),
  endsOn: calendarDate.nullable(),
  scheduleNotes: optionalText,
};
export const createSchema = z.strictObject({
  ...classFields,
  capacity: classFields.capacity.default(null),
  startsOn: classFields.startsOn.default(null),
  endsOn: classFields.endsOn.default(null),
});

const CLASS_TRANSITIONS: Record<ClassStatus, readonly ClassStatus[]> = {
  planned: ["active", "cancelled"],
  active: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

function checkDates(startsOn: string | null, endsOn: string | null) {
  if (startsOn && endsOn && endsOn < startsOn)
    throw validationFailed("A class must end on or after its start.");
}

async function lockClass(tx: Database, classId: string) {
  const [row] = await tx
    .select()
    .from(trainingClasses)
    .where(eq(trainingClasses.id, classId))
    .for("update");
  if (!row) throw notFound("Training class");
  const [offering] = await tx
    .select()
    .from(intakeOfferings)
    .where(eq(intakeOfferings.id, row.offeringId));
  await lockConfigurableIntake(tx, offering.intakeId);
  return { row, intakeId: offering.intakeId };
}

export async function createTrainingClass(ctx: AdminContext, offeringId: string, input: unknown) {
  const values = parseInput(createSchema, input);
  checkDates(values.startsOn, values.endsOn);
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    const [offering] = await tx
      .select()
      .from(intakeOfferings)
      .where(eq(intakeOfferings.id, offeringId));
    if (!offering) throw notFound("Programme offering");
    await lockConfigurableIntake(tx, offering.intakeId);
    const [row] = await tx
      .insert(trainingClasses)
      .values({ ...values, offeringId })
      .returning();
    await recordAudit(tx, actor, {
      action: "training_class.created",
      entityType: "intake",
      entityId: offering.intakeId,
      data: { classId: row.id, offeringId, ...values },
    });
    return row;
  });
}

export async function updateTrainingClass(ctx: AdminContext, classId: string, input: unknown) {
  const values = parseInput(z.strictObject(classFields).partial(), input);
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    const { row: current, intakeId } = await lockClass(tx, classId);
    if (current.status === "completed" || current.status === "cancelled") {
      throw conflict("Completed or cancelled classes cannot be edited.");
    }
    checkDates(
      values.startsOn !== undefined ? values.startsOn : current.startsOn,
      values.endsOn !== undefined ? values.endsOn : current.endsOn,
    );
    const [row] = await tx
      .update(trainingClasses)
      .set(values)
      .where(eq(trainingClasses.id, classId))
      .returning();
    await recordAudit(tx, actor, {
      action: "training_class.updated",
      entityType: "intake",
      entityId: intakeId,
      data: { classId, changes: values },
    });
    return row;
  });
}

export async function setTrainingClassStatus(ctx: AdminContext, classId: string, input: unknown) {
  const to = parseInput(z.enum(["planned", "active", "completed", "cancelled"]), input);
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    const { row: current, intakeId } = await lockClass(tx, classId);
    if (!CLASS_TRANSITIONS[current.status].includes(to))
      throw invalidTransition("Training class", current.status, to);
    const [row] = await tx
      .update(trainingClasses)
      .set({ status: to })
      .where(eq(trainingClasses.id, classId))
      .returning();
    await recordAudit(tx, actor, {
      action: "training_class.status_changed",
      entityType: "intake",
      entityId: intakeId,
      data: { classId, from: current.status, to },
    });
    return row;
  });
}
