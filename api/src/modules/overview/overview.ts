import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";

import type { AdminContext } from "@/auth/admin-context";
import type { Permission } from "@/auth/permissions";
import {
  applications,
  enquiries,
  enrollments,
  intakeOfferings,
  intakes,
  paymentAttempts,
  payments,
  programmes,
  reconciliationIssues,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { localDate } from "@/shared/dates";
import { AppError } from "@/shared/errors";
import { OPEN_ATTEMPT_STATUSES } from "@/modules/payments/online";

/*
 * The dashboard summary: admissions, payments, intakes, enrolments and
 * website enquiries. One request, read-only, and each part only for an
 * administrator holding the permission that already guards it elsewhere:
 * a part they may not see is null, never an empty-looking zero.
 */

const DAY = 24 * 60 * 60 * 1000;
const AWAITING_DECISION = ["submitted", "under_review", "waitlisted"] as const;

function allowed(ctx: AdminContext, permission: Permission) {
  return ctx.actor?.permissions.has(permission) ?? false;
}

async function admissions(db: Database, now: Date) {
  const byStatus = await db
    .select({ status: applications.status, total: count() })
    .from(applications)
    .groupBy(applications.status);
  const counts = Object.fromEntries(byStatus.map((r) => [r.status, r.total])) as Record<
    string,
    number
  >;
  const [{ lastWeek }] = await db
    .select({ lastWeek: count() })
    .from(applications)
    .where(gte(applications.submittedAt, new Date(now.getTime() - 7 * DAY)));
  const recent = await db
    .select({
      id: applications.id,
      reference: applications.reference,
      fullName: applications.fullName,
      status: applications.status,
      submittedAt: applications.submittedAt,
      programme: programmes.name,
    })
    .from(applications)
    .innerJoin(intakeOfferings, eq(intakeOfferings.id, applications.offeringId))
    .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
    .orderBy(desc(applications.submittedAt), desc(applications.id))
    .limit(6);
  return {
    new: counts.submitted ?? 0,
    underReview: counts.under_review ?? 0,
    waitlisted: counts.waitlisted ?? 0,
    accepted: counts.accepted ?? 0,
    awaitingDecision: AWAITING_DECISION.reduce((sum, s) => sum + (counts[s] ?? 0), 0),
    lastSevenDays: lastWeek,
    recent,
  };
}

async function paymentSummary(db: Database, now: Date) {
  const received = await db
    .select({
      currency: payments.currency,
      amountMinor: sql<string>`coalesce(sum(${payments.amountMinor}), 0)`,
      payments: count(),
    })
    .from(payments)
    .where(
      and(
        eq(payments.status, "confirmed"),
        gte(payments.receivedAt, new Date(now.getTime() - 30 * DAY)),
      ),
    )
    .groupBy(payments.currency);
  const [{ inProgress }] = await db
    .select({ inProgress: count() })
    .from(paymentAttempts)
    .where(inArray(paymentAttempts.status, [...OPEN_ATTEMPT_STATUSES]));
  const [{ openIssues }] = await db
    .select({ openIssues: count() })
    .from(reconciliationIssues)
    .where(eq(reconciliationIssues.status, "open"));
  return {
    lastThirtyDays: received.map((r) => ({
      currency: r.currency,
      amountMinor: Number(r.amountMinor),
      payments: r.payments,
    })),
    inProgress,
    openIssues,
  };
}

/* Published intakes, soonest closing first, with how many applications each has. */
async function intakeSummary(db: Database, now: Date) {
  const rows = await db
    .select({
      id: intakes.id,
      name: intakes.name,
      timeZone: intakes.timeZone,
      opensOn: intakes.enrollmentOpensOn,
      closesOn: intakes.enrollmentClosesOn,
    })
    .from(intakes)
    .where(eq(intakes.status, "published"))
    .orderBy(sql`${intakes.enrollmentClosesOn} ASC NULLS LAST`, intakes.name);
  const [{ drafts }] = await db
    .select({ drafts: count() })
    .from(intakes)
    .where(eq(intakes.status, "draft"));
  const perIntake = rows.length
    ? await db
        .select({ intakeId: intakeOfferings.intakeId, total: count() })
        .from(applications)
        .innerJoin(intakeOfferings, eq(intakeOfferings.id, applications.offeringId))
        .where(
          inArray(
            intakeOfferings.intakeId,
            rows.map((r) => r.id),
          ),
        )
        .groupBy(intakeOfferings.intakeId)
    : [];
  const applicationsFor = new Map(perIntake.map((r) => [r.intakeId, r.total]));
  return {
    published: rows.map(({ timeZone, ...row }) => {
      const today = localDate(now, timeZone);
      const window =
        !row.opensOn || !row.closesOn
          ? ("no_dates" as const)
          : today < row.opensOn
            ? ("not_yet_open" as const)
            : today > row.closesOn
              ? ("ended" as const)
              : ("open" as const);
      return { ...row, applications: applicationsFor.get(row.id) ?? 0, window };
    }),
    drafts,
  };
}

/* Students by enrolment state, and accepted applicants not yet enrolled. */
async function enrollmentSummary(db: Database) {
  const byStatus = await db
    .select({ status: enrollments.status, total: count() })
    .from(enrollments)
    .groupBy(enrollments.status);
  const total = (status: string) => byStatus.find((r) => r.status === status)?.total ?? 0;
  const [{ awaitingEnrolment }] = await db
    .select({ awaitingEnrolment: count() })
    .from(applications)
    .leftJoin(enrollments, eq(enrollments.applicationId, applications.id))
    .where(and(eq(applications.status, "accepted"), isNull(enrollments.id)));
  return {
    active: total("active"),
    pending: total("pending"),
    deferred: total("deferred"),
    awaitingEnrolment,
  };
}

/* Enquiries waiting for someone to pick them up, and the newest open ones. */
async function enquirySummary(db: Database) {
  const rows = await db
    .select({ kind: enquiries.kind, total: count() })
    .from(enquiries)
    .where(eq(enquiries.status, "new"))
    .groupBy(enquiries.kind);
  const total = (kind: string) => rows.find((r) => r.kind === kind)?.total ?? 0;
  const recent = await db
    .select({
      id: enquiries.id,
      kind: enquiries.kind,
      status: enquiries.status,
      fullName: enquiries.fullName,
      organisation: enquiries.organisation,
      submittedAt: enquiries.submittedAt,
    })
    .from(enquiries)
    .where(inArray(enquiries.status, ["new", "in_progress"]))
    .orderBy(desc(enquiries.submittedAt), desc(enquiries.id))
    .limit(5);
  return { newPartnership: total("partnership"), newContact: total("contact"), recent };
}

export async function getOverview(ctx: AdminContext, now = new Date()) {
  if (!ctx.actor) throw new AppError("unauthenticated", "Sign in as an administrator.");
  const { db } = ctx;
  return {
    admissions: allowed(ctx, "academy.applications.read") ? await admissions(db, now) : null,
    payments: allowed(ctx, "academy.payments.manage") ? await paymentSummary(db, now) : null,
    intakes: allowed(ctx, "academy.intakes.manage") ? await intakeSummary(db, now) : null,
    enrollments: allowed(ctx, "academy.enrollments.manage") ? await enrollmentSummary(db) : null,
    enquiries: allowed(ctx, "platform.enquiries.manage") ? await enquirySummary(db) : null,
  };
}
