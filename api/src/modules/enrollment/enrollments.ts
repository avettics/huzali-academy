import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { adminTransaction, type AdminContext } from "@/auth/admin-context";
import { PLACE_HOLDING_STATUSES } from "@/modules/academy/enrollment-counts";
import { loadOffering } from "@/modules/academy/offering-availability";
import { id, optionalText, parseInput } from "@/shared/validation";
import { recordAudit } from "@/modules/audit/record";
import { applications, enrollments, feeObligations, trainingClasses } from "@/database/schema";
import type { Database } from "@/database/types";
import { conflict, invalidTransition, notFound } from "@/shared/errors";
import { getSetting } from "@/modules/settings/settings";

/*
 * Enrolment turns an accepted application into a place on the programme.
 * Capacity is enforced at three levels (intake, programme offering, class)
 * while holding row locks taken in a fixed order: intake, offering, class.
 * Two administrators enrolling the last place at once therefore queue, and
 * the second sees the place taken.
 */

type EnrollmentStatus = (typeof enrollments.$inferSelect)["status"];

export const ENROLLMENT_TRANSITIONS: Record<EnrollmentStatus, readonly EnrollmentStatus[]> = {
  pending: ["active", "withdrawn"],
  active: ["deferred", "withdrawn", "completed"],
  deferred: ["active", "withdrawn"],
  withdrawn: [],
  completed: [],
};

const ENROLLABLE_INTAKE_STATUSES = ["published", "suspended", "closed"];

/* Locks the class (after intake and offering) and checks it can take one more. */
async function lockClassWithRoom(
  tx: Database,
  offeringId: string,
  trainingClassId: string,
  ignoreEnrollmentId?: string,
) {
  const [trainingClass] = await tx
    .select()
    .from(trainingClasses)
    .where(and(eq(trainingClasses.id, trainingClassId), eq(trainingClasses.offeringId, offeringId)))
    .for("update");
  if (!trainingClass) throw notFound("Class in this programme");
  if (trainingClass.status !== "planned" && trainingClass.status !== "active") {
    throw conflict("This class is not taking students.");
  }
  if (trainingClass.capacity !== null) {
    const [{ taken }] = await tx
      .select({ taken: sql<number>`count(*)::int` })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.trainingClassId, trainingClass.id),
          inArray(enrollments.status, [...PLACE_HOLDING_STATUSES]),
          ignoreEnrollmentId ? sql`${enrollments.id} <> ${ignoreEnrollmentId}` : undefined,
        ),
      );
    if (taken >= trainingClass.capacity) throw conflict("This class is full.");
  }
  return trainingClass;
}

/* Locks intake and offering and checks both have a free place. */
async function lockOfferingWithRoom(tx: Database, offeringId: string) {
  const loaded = await loadOffering(tx, offeringId, "update");
  if (!ENROLLABLE_INTAKE_STATUSES.includes(loaded.intake.status)) {
    throw conflict("This intake is not taking enrolments.");
  }
  const full = (capacity: number | null, taken: number) => capacity !== null && taken >= capacity;
  if (full(loaded.intake.capacity, loaded.intakeTaken)) throw conflict("This intake is full.");
  if (full(loaded.offering.capacity, loaded.offeringTaken)) {
    throw conflict("This programme is full.");
  }
  return loaded;
}

async function assertRequiredFeesPaid(tx: Database, applicationId: string) {
  const required = await getSetting(tx, "enrollments.requiredPaidFees");
  if (required.length === 0) return;
  const unpaid = await tx
    .select({ kind: feeObligations.kind })
    .from(feeObligations)
    .where(
      and(
        eq(feeObligations.applicationId, applicationId),
        inArray(feeObligations.kind, required),
        eq(feeObligations.status, "outstanding"),
      ),
    );
  if (unpaid.length) {
    throw conflict("Required fees are not yet paid.", {
      unpaid: [...new Set(unpaid.map((u) => u.kind))],
    });
  }
}

export const enrollSchema = z.strictObject({
  applicationId: id,
  trainingClassId: id.nullish(),
});

export async function enrollApplicant(ctx: AdminContext, input: unknown) {
  const values = parseInput(enrollSchema, input);
  return adminTransaction(ctx, "academy.enrollments.manage", async (tx, actor) => {
    const [application] = await tx
      .select()
      .from(applications)
      .where(eq(applications.id, values.applicationId))
      .for("update");
    if (!application) throw notFound("Application");
    if (application.status !== "accepted" || !application.personId) {
      throw conflict("Only accepted applications can be enrolled.");
    }
    await assertRequiredFeesPaid(tx, application.id);
    await lockOfferingWithRoom(tx, application.offeringId);
    if (values.trainingClassId) {
      await lockClassWithRoom(tx, application.offeringId, values.trainingClassId);
    }
    const now = new Date();
    const [enrollment] = await tx
      .insert(enrollments)
      .values({
        applicationId: application.id,
        personId: application.personId,
        offeringId: application.offeringId,
        trainingClassId: values.trainingClassId ?? null,
        status: "active",
        enrolledAt: now,
        statusChangedAt: now,
      })
      .returning();
    await recordAudit(tx, actor, {
      action: "enrollment.created",
      entityType: "enrollment",
      entityId: enrollment.id,
      data: {
        applicationId: application.id,
        trainingClassId: enrollment.trainingClassId,
      },
    });
    return enrollment;
  });
}

async function lockEnrollment(tx: Database, enrollmentId: string) {
  const [enrollment] = await tx
    .select()
    .from(enrollments)
    .where(eq(enrollments.id, enrollmentId))
    .for("update");
  if (!enrollment) throw notFound("Enrolment");
  return enrollment;
}

export const assignSchema = z.strictObject({
  enrollmentId: id,
  /* Null removes the student from their class. */
  trainingClassId: id.nullable(),
});

/* Moves a student into a class of their programme, within its capacity. */
export async function assignClass(ctx: AdminContext, input: unknown) {
  const values = parseInput(assignSchema, input);
  return adminTransaction(ctx, "academy.enrollments.manage", async (tx, actor) => {
    const enrollment = await lockEnrollment(tx, values.enrollmentId);
    if (enrollment.status === "withdrawn" || enrollment.status === "completed") {
      throw conflict("This enrolment has ended.");
    }
    if (values.trainingClassId) {
      await lockClassWithRoom(tx, enrollment.offeringId, values.trainingClassId, enrollment.id);
    }
    await tx
      .update(enrollments)
      .set({ trainingClassId: values.trainingClassId })
      .where(eq(enrollments.id, enrollment.id));
    await recordAudit(tx, actor, {
      action: "enrollment.class_assigned",
      entityType: "enrollment",
      entityId: enrollment.id,
      data: { from: enrollment.trainingClassId, to: values.trainingClassId },
    });
  });
}

export const statusSchema = z.strictObject({
  enrollmentId: id,
  status: z.enum(["pending", "active", "deferred", "withdrawn", "completed"]),
  reason: optionalText,
});

/*
 * Changes an enrolment's status. Returning to "active" from "deferred"
 * takes a place again, so capacity is re-checked under the same locks.
 */
export async function setEnrollmentStatus(ctx: AdminContext, input: unknown) {
  const values = parseInput(statusSchema, input);
  return adminTransaction(ctx, "academy.enrollments.manage", async (tx, actor) => {
    const [ref] = await tx
      .select({ offeringId: enrollments.offeringId })
      .from(enrollments)
      .where(eq(enrollments.id, values.enrollmentId));
    if (!ref) throw notFound("Enrolment");
    const regainsPlace = values.status === "active";
    // Lock order: intake, offering, class, then the enrolment itself.
    if (regainsPlace) await loadOffering(tx, ref.offeringId, "update");
    const enrollment = await lockEnrollment(tx, values.enrollmentId);
    if (!ENROLLMENT_TRANSITIONS[enrollment.status].includes(values.status)) {
      throw invalidTransition("Enrolment", enrollment.status, values.status);
    }
    if (regainsPlace && enrollment.status === "deferred") {
      await lockOfferingWithRoom(tx, enrollment.offeringId);
      if (enrollment.trainingClassId) {
        await lockClassWithRoom(
          tx,
          enrollment.offeringId,
          enrollment.trainingClassId,
          enrollment.id,
        );
      }
    }
    await tx
      .update(enrollments)
      .set({ status: values.status, statusChangedAt: new Date() })
      .where(eq(enrollments.id, enrollment.id));
    await recordAudit(tx, actor, {
      action: `enrollment.${values.status}`,
      entityType: "enrollment",
      entityId: enrollment.id,
      data: { from: enrollment.status, reason: values.reason },
    });
  });
}
