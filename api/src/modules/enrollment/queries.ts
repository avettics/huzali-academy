import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";

import { adminRead, type AdminContext } from "@/auth/admin-context";
import { PLACE_HOLDING_STATUSES } from "@/modules/academy/enrollment-counts";
import {
  applications,
  enrollments,
  intakeOfferings,
  intakes,
  people,
  programmes,
  trainingClasses,
} from "@/database/schema";
import { containsPattern, id, parseInput } from "@/shared/validation";

/* Reads for the Enrollments page. Changes live in ./enrollments.ts. */

export const enrollmentListSchema = z.strictObject({
  intakeId: id.optional(),
  status: z.array(z.enum(enrollments.status.enumValues)).optional(),
  /* Student name or application reference; part of either is enough. */
  search: z.string().trim().max(100).optional(),
  limit: z.int().min(1).max(200).default(100),
  offset: z.int().min(0).default(0),
});

/* Students, most recently enrolled first. */
export async function listEnrollments(ctx: AdminContext, input: unknown = {}) {
  const filter = parseInput(enrollmentListSchema, input);
  const term = filter.search ? containsPattern(filter.search) : null;
  return adminRead(ctx, "academy.enrollments.manage", async (db) => {
    const rows = await db
      .select({
        id: enrollments.id,
        status: enrollments.status,
        enrolledAt: enrollments.enrolledAt,
        statusChangedAt: enrollments.statusChangedAt,
        offeringId: enrollments.offeringId,
        fullName: people.fullName,
        applicationId: applications.id,
        applicationReference: applications.reference,
        programme: programmes.name,
        intakeId: intakes.id,
        intakeName: intakes.name,
        classId: trainingClasses.id,
        className: trainingClasses.name,
      })
      .from(enrollments)
      .innerJoin(people, eq(people.id, enrollments.personId))
      .innerJoin(applications, eq(applications.id, enrollments.applicationId))
      .innerJoin(intakeOfferings, eq(intakeOfferings.id, enrollments.offeringId))
      .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
      .innerJoin(intakes, eq(intakes.id, intakeOfferings.intakeId))
      .leftJoin(trainingClasses, eq(trainingClasses.id, enrollments.trainingClassId))
      .where(
        and(
          filter.intakeId ? eq(intakes.id, filter.intakeId) : undefined,
          filter.status?.length ? inArray(enrollments.status, filter.status) : undefined,
          term ? or(ilike(people.fullName, term), ilike(applications.reference, term)) : undefined,
        ),
      )
      .orderBy(desc(enrollments.enrolledAt), desc(enrollments.id))
      .limit(filter.limit)
      .offset(filter.offset);
    return rows.map(
      ({
        applicationId,
        applicationReference,
        intakeId,
        intakeName,
        classId,
        className,
        ...row
      }) => ({
        ...row,
        application: { id: applicationId, reference: applicationReference },
        intake: { id: intakeId, name: intakeName },
        trainingClass: classId && className ? { id: classId, name: className } : null,
      }),
    );
  });
}

/*
 * The classes of one programme offering with the places they have left,
 * for choosing a student's class. Capacity is still checked, under lock,
 * when the change is made.
 */
export async function listOfferingClasses(ctx: AdminContext, offeringId: unknown) {
  const key = parseInput(id, offeringId);
  return adminRead(ctx, "academy.enrollments.manage", async (db) => {
    const classes = await db
      .select({
        id: trainingClasses.id,
        name: trainingClasses.name,
        status: trainingClasses.status,
        capacity: trainingClasses.capacity,
        startsOn: trainingClasses.startsOn,
        taken: sql<number>`(
          SELECT count(*)::int FROM enrollments e
          WHERE e.training_class_id = "training_classes"."id"
            AND e.status IN (${sql.join(
              PLACE_HOLDING_STATUSES.map((s) => sql`${s}`),
              sql`, `,
            )})
        )`,
      })
      .from(trainingClasses)
      .where(eq(trainingClasses.offeringId, key))
      .orderBy(asc(trainingClasses.startsOn), asc(trainingClasses.name));
    return classes.map((c) => ({
      ...c,
      taken: Number(c.taken),
      open: c.status === "planned" || c.status === "active",
    }));
  });
}
