import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { recordAudit } from "@/modules/audit/record";
import {
  applications,
  editions,
  feeDefinitions,
  intakeOfferings,
  intakes,
  locations,
  programmes,
  trainingClasses,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { conflict, invalidTransition, notFound, validationFailed } from "@/shared/errors";

import type { IntakeStatus } from "@/modules/academy/availability";
import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { countPlacesTaken } from "@/modules/academy/enrollment-counts";
import { calendarDate, capacity, id, name, parseInput, slug, timeZone } from "@/shared/validation";

export const settingsFields = {
  name,
  slug,
  timeZone,
  enrollmentOpensOn: calendarDate.nullable(),
  enrollmentClosesOn: calendarDate.nullable(),
  capacity: capacity.nullable(),
};
export const createSchema = z.strictObject({
  editionId: id,
  locationId: id,
  name,
  slug,
  /* Defaults to the location's time zone. */
  timeZone: timeZone.optional(),
  enrollmentOpensOn: calendarDate.nullable().default(null),
  enrollmentClosesOn: calendarDate.nullable().default(null),
  capacity: capacity.nullable().default(null),
});
export const settingsSchema = z.strictObject(settingsFields).partial();
export const offeringSchema = z.strictObject({
  programmeId: id,
  capacity: capacity.nullable().default(null),
});
export const offeringUpdateSchema = z
  .strictObject({
    capacity: capacity.nullable(),
    status: z.enum(["open", "closed"]),
  })
  .partial();

/* Intake lifecycle. Cancelled is final; a closed intake may be reopened. */
export const INTAKE_TRANSITIONS: Record<IntakeStatus, readonly IntakeStatus[]> = {
  draft: ["published", "cancelled"],
  published: ["suspended", "closed", "cancelled"],
  suspended: ["published", "closed", "cancelled"],
  closed: ["published", "cancelled"],
  cancelled: [],
};

function checkWindow(opensOn: string | null, closesOn: string | null) {
  if (opensOn && closesOn && closesOn < opensOn) {
    throw validationFailed("Enrollment must close on or after the day it opens.");
  }
}

export async function lockIntake(tx: Database, intakeId: string) {
  const [row] = await tx.select().from(intakes).where(eq(intakes.id, intakeId)).for("update");
  if (!row) throw notFound("Intake");
  return row;
}

/* Locks an intake that may still be configured (anything but cancelled). */
export async function lockConfigurableIntake(tx: Database, intakeId: string) {
  const row = await lockIntake(tx, intakeId);
  if (row.status === "cancelled") throw conflict("Cancelled intakes cannot be changed.");
  return row;
}

export async function createIntake(ctx: AdminContext, input: unknown) {
  const values = parseInput(createSchema, input);
  checkWindow(values.enrollmentOpensOn, values.enrollmentClosesOn);
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    const [edition] = await tx
      .select()
      .from(editions)
      .where(eq(editions.id, values.editionId))
      .for("share");
    if (!edition) throw notFound("Edition");
    if (edition.status === "archived" || edition.status === "completed") {
      throw conflict("Intakes can only be added to planned or active editions.");
    }
    const [location] = await tx
      .select()
      .from(locations)
      .where(eq(locations.id, values.locationId))
      .for("share");
    if (!location) throw notFound("Location");
    if (location.status !== "active") throw conflict("This location is archived.");

    const [row] = await tx
      .insert(intakes)
      .values({ ...values, timeZone: values.timeZone ?? location.timeZone })
      .returning();
    await recordAudit(tx, actor, {
      action: "intake.created",
      entityType: "intake",
      entityId: row.id,
      data: { ...values, timeZone: row.timeZone },
    });
    return row;
  });
}

/* Name, slug, time zone, enrollment dates and capacity. */
export async function updateIntakeSettings(ctx: AdminContext, intakeId: string, input: unknown) {
  const values = parseInput(settingsSchema, input);
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    const current = await lockConfigurableIntake(tx, intakeId);
    const opensOn =
      values.enrollmentOpensOn !== undefined ? values.enrollmentOpensOn : current.enrollmentOpensOn;
    const closesOn =
      values.enrollmentClosesOn !== undefined
        ? values.enrollmentClosesOn
        : current.enrollmentClosesOn;
    checkWindow(opensOn, closesOn);
    if (current.status !== "draft" && (!opensOn || !closesOn)) {
      throw validationFailed("A published intake needs both enrollment dates.");
    }
    if (values.capacity != null) {
      const offerings = await tx
        .select({ id: intakeOfferings.id })
        .from(intakeOfferings)
        .where(eq(intakeOfferings.intakeId, intakeId));
      const taken = [
        ...(
          await countPlacesTaken(
            tx,
            offerings.map((o) => o.id),
          )
        ).values(),
      ].reduce((a, b) => a + b, 0);
      if (values.capacity < taken)
        throw conflict(`Capacity cannot be below the ${taken} places already taken.`);
    }
    const [row] = await tx.update(intakes).set(values).where(eq(intakes.id, intakeId)).returning();
    await recordAudit(tx, actor, {
      action: "intake.settings_updated",
      entityType: "intake",
      entityId: intakeId,
      data: { changes: values, previous: pick(current, Object.keys(values)) },
    });
    return row;
  });
}

/* Offers a programme in an intake. */
export async function assignProgramme(ctx: AdminContext, intakeId: string, input: unknown) {
  const values = parseInput(offeringSchema, input);
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    await lockConfigurableIntake(tx, intakeId);
    const [programme] = await tx
      .select()
      .from(programmes)
      .where(eq(programmes.id, values.programmeId))
      .for("share");
    if (!programme) throw notFound("Programme");
    if (programme.status !== "active") throw conflict("This programme is archived.");
    const [row] = await tx
      .insert(intakeOfferings)
      .values({ ...values, intakeId })
      .returning();
    await recordAudit(tx, actor, {
      action: "intake.programme_assigned",
      entityType: "intake",
      entityId: intakeId,
      data: {
        offeringId: row.id,
        programmeId: values.programmeId,
        capacity: values.capacity,
      },
    });
    return row;
  });
}

async function lockOffering(tx: Database, offeringId: string) {
  const [offering] = await tx
    .select()
    .from(intakeOfferings)
    .where(eq(intakeOfferings.id, offeringId))
    .for("update");
  if (!offering) throw notFound("Programme offering");
  const intake = await lockConfigurableIntake(tx, offering.intakeId);
  return { offering, intake };
}

export async function updateOffering(ctx: AdminContext, offeringId: string, input: unknown) {
  const values = parseInput(offeringUpdateSchema, input);
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    const { offering } = await lockOffering(tx, offeringId);
    if (values.capacity != null) {
      const taken = (await countPlacesTaken(tx, [offeringId])).get(offeringId) ?? 0;
      if (values.capacity < taken)
        throw conflict(`Capacity cannot be below the ${taken} places already taken.`);
    }
    const [row] = await tx
      .update(intakeOfferings)
      .set(values)
      .where(eq(intakeOfferings.id, offeringId))
      .returning();
    await recordAudit(tx, actor, {
      action: "intake.offering_updated",
      entityType: "intake",
      entityId: offering.intakeId,
      data: {
        offeringId,
        changes: values,
        previous: pick(offering, Object.keys(values)),
      },
    });
    return row;
  });
}

/*
 * Removes a programme from a draft intake that has no applications, classes
 * or fees for it. Otherwise close the offering instead.
 */
export async function removeOffering(ctx: AdminContext, offeringId: string) {
  return adminTransaction(ctx, "academy.intakes.manage", async (tx, actor) => {
    const { offering, intake } = await lockOffering(tx, offeringId);
    if (intake.status !== "draft")
      throw conflict("Only draft intakes can lose a programme; close it instead.");
    const [used] = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.offeringId, offeringId))
      .limit(1);
    if (used) throw conflict("This programme already has applications; close it instead.");
    await tx.delete(feeDefinitions).where(eq(feeDefinitions.offeringId, offeringId));
    await tx.delete(trainingClasses).where(eq(trainingClasses.offeringId, offeringId));
    await tx.delete(intakeOfferings).where(eq(intakeOfferings.id, offeringId));
    await recordAudit(tx, actor, {
      action: "intake.programme_removed",
      entityType: "intake",
      entityId: offering.intakeId,
      data: { offeringId, programmeId: offering.programmeId },
    });
  });
}

/* Moves an intake through its lifecycle; invalid moves are rejected. */
export async function transitionIntake(ctx: AdminContext, intakeId: string, input: unknown) {
  const to = parseInput(z.enum(["published", "suspended", "closed", "cancelled"]), input);
  return adminTransaction(ctx, "academy.intakes.publish", async (tx, actor) => {
    const current = await lockIntake(tx, intakeId);
    if (!INTAKE_TRANSITIONS[current.status].includes(to)) {
      throw invalidTransition("Intake", current.status, to);
    }
    if (to === "published") await checkPublishable(tx, current);
    const [row] = await tx
      .update(intakes)
      .set({ status: to, statusChangedAt: new Date() })
      .where(eq(intakes.id, intakeId))
      .returning();
    await recordAudit(tx, actor, {
      action: "intake.status_changed",
      entityType: "intake",
      entityId: intakeId,
      data: { from: current.status, to },
    });
    return row;
  });
}

export const publishIntake = (ctx: AdminContext, intakeId: string) =>
  transitionIntake(ctx, intakeId, "published");
export const suspendIntake = (ctx: AdminContext, intakeId: string) =>
  transitionIntake(ctx, intakeId, "suspended");
export const closeIntake = (ctx: AdminContext, intakeId: string) =>
  transitionIntake(ctx, intakeId, "closed");
export const cancelIntake = (ctx: AdminContext, intakeId: string) =>
  transitionIntake(ctx, intakeId, "cancelled");

/* What still stands between an intake and publication (empty when it is ready). */
async function publishProblems(tx: Database, intake: typeof intakes.$inferSelect) {
  const problems: string[] = [];
  if (!intake.enrollmentOpensOn || !intake.enrollmentClosesOn)
    problems.push("Set both enrollment dates.");
  const [location] = await tx
    .select({ status: locations.status })
    .from(locations)
    .where(eq(locations.id, intake.locationId));
  if (location?.status !== "active") problems.push("The location is archived.");
  const [edition] = await tx
    .select({ status: editions.status })
    .from(editions)
    .where(eq(editions.id, intake.editionId));
  if (edition?.status !== "planned" && edition?.status !== "active")
    problems.push("The edition is not planned or active.");
  const [offering] = await tx
    .select({ id: intakeOfferings.id })
    .from(intakeOfferings)
    .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
    .where(
      and(
        eq(intakeOfferings.intakeId, intake.id),
        eq(intakeOfferings.status, "open"),
        eq(programmes.status, "active"),
      ),
    )
    .limit(1);
  if (!offering) problems.push("Offer at least one open, active programme.");
  return problems;
}

async function checkPublishable(tx: Database, intake: typeof intakes.$inferSelect) {
  const problems = await publishProblems(tx, intake);
  if (problems.length) throw conflict("This intake is not ready to publish.", { problems });
}

/* Full configuration of one intake, for administrators. */
export async function getIntakeForAdmin(ctx: AdminContext, intakeId: string) {
  return adminRead(ctx, "academy.intakes.manage", async (db) => {
    const [intake] = await db.select().from(intakes).where(eq(intakes.id, intakeId));
    if (!intake) throw notFound("Intake");
    const offerings = await db
      .select({ offering: intakeOfferings, programmeName: programmes.name })
      .from(intakeOfferings)
      .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
      .where(eq(intakeOfferings.intakeId, intakeId))
      .orderBy(asc(programmes.name));
    const placesTaken = await countPlacesTaken(
      db,
      offerings.map((o) => o.offering.id),
    );
    const fees = await db
      .select()
      .from(feeDefinitions)
      .where(eq(feeDefinitions.intakeId, intakeId))
      .orderBy(asc(feeDefinitions.createdAt));
    const offeringIds = offerings.map((o) => o.offering.id);
    const classes = offeringIds.length
      ? await db
          .select()
          .from(trainingClasses)
          .where(inArray(trainingClasses.offeringId, offeringIds))
          .orderBy(asc(trainingClasses.name))
      : [];
    return {
      intake,
      /* Status changes the lifecycle allows from here (permissions aside). */
      allowedTransitions: INTAKE_TRANSITIONS[intake.status],
      /* Empty when the intake could be published now. */
      publishProblems: intake.status === "cancelled" ? [] : await publishProblems(db, intake),
      offerings: offerings.map((o) => ({
        ...o.offering,
        programmeName: o.programmeName,
        placesTaken: placesTaken.get(o.offering.id) ?? 0,
        classes: classes.filter((c) => c.offeringId === o.offering.id),
      })),
      fees,
    };
  });
}

function pick<T extends object>(source: T, keys: string[]) {
  return Object.fromEntries(keys.filter((k) => k in source).map((k) => [k, source[k as keyof T]]));
}

/* All intakes with their edition and location names, most recent first. */
export async function listIntakes(ctx: AdminContext) {
  return adminRead(ctx, "academy.intakes.manage", (db) =>
    db
      .select({
        id: intakes.id,
        name: intakes.name,
        slug: intakes.slug,
        status: intakes.status,
        enrollmentOpensOn: intakes.enrollmentOpensOn,
        enrollmentClosesOn: intakes.enrollmentClosesOn,
        capacity: intakes.capacity,
        timeZone: intakes.timeZone,
        edition: { id: editions.id, name: editions.name },
        location: { id: locations.id, name: locations.name },
      })
      .from(intakes)
      .innerJoin(editions, eq(editions.id, intakes.editionId))
      .innerJoin(locations, eq(locations.id, intakes.locationId))
      .orderBy(desc(editions.sequence), asc(intakes.name)),
  );
}
