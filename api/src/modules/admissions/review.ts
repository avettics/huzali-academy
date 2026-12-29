import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { PLACE_HOLDING_STATUSES } from "@/modules/academy/enrollment-counts";
import { containsPattern, id, optionalText, parseInput } from "@/shared/validation";
import { recordAudit } from "@/modules/audit/record";
import type { Actor } from "@/auth/actor";
import {
  applications,
  auditEvents,
  editions,
  enrollments,
  feeObligations,
  intakeOfferings,
  intakes,
  locations,
  paymentAllocations,
  paymentAttempts,
  people,
  programmes,
  trainingClasses,
} from "@/database/schema";
import { holdBlocksPayment, paymentHolds } from "@/modules/payments/hold";
import { OPEN_ATTEMPT_STATUSES } from "@/modules/payments/online";
import type { Database } from "@/database/types";
import { conflict, invalidTransition, notFound, validationFailed } from "@/shared/errors";
import { applicationBalance, chargeFee } from "@/modules/finance/obligations";
import { getSetting } from "@/modules/settings/settings";

export type ApplicationStatus = (typeof applications.$inferSelect)["status"];

/* Allowed status changes. Rejected, withdrawn and lapsed are final (lapsing is automatic). */
export const APPLICATION_TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  submitted: ["under_review", "waitlisted", "accepted", "rejected", "withdrawn"],
  under_review: ["waitlisted", "accepted", "rejected", "withdrawn"],
  waitlisted: ["under_review", "accepted", "rejected", "withdrawn"],
  accepted: ["withdrawn"],
  rejected: [],
  withdrawn: [],
  lapsed: [],
};

async function lockApplication(tx: Database, applicationId: string) {
  const [application] = await tx
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for("no key update"); // see lockApplicationFee (payments/online.ts)
  if (!application) throw notFound("Application");
  return application;
}

function assertTransition(from: ApplicationStatus, to: ApplicationStatus) {
  if (!APPLICATION_TRANSITIONS[from].includes(to)) {
    throw invalidTransition("Application", from, to);
  }
}

/*
 * What staff see about an application's registration fee in lists: a
 * payment being confirmed or needing review outranks the fee's own status.
 */
export type RegistrationPaymentState =
  "none" | "unpaid" | "processing" | "review" | "paid" | "waived" | "cancelled";

async function registrationPayment(db: Database, applicationIds: string[]) {
  const result = new Map<
    string,
    { state: RegistrationPaymentState; amountMinor: number; currency: string } | null
  >();
  if (!applicationIds.length) return result;
  const fees = await db
    .select({
      applicationId: feeObligations.applicationId,
      status: feeObligations.status,
      amountMinor: feeObligations.amountMinor,
      currency: feeObligations.currency,
    })
    .from(feeObligations)
    .where(
      and(
        inArray(feeObligations.applicationId, applicationIds),
        eq(feeObligations.kind, "registration"),
      ),
    )
    .orderBy(asc(feeObligations.createdAt));
  const attempts = await db
    .select({ applicationId: paymentAttempts.applicationId, status: paymentAttempts.status })
    .from(paymentAttempts)
    .where(
      and(
        inArray(paymentAttempts.applicationId, applicationIds),
        inArray(paymentAttempts.status, [...OPEN_ATTEMPT_STATUSES, "mismatch"]),
      ),
    );
  const open = new Set(attempts.filter((a) => a.status !== "mismatch").map((a) => a.applicationId));
  // A refund under review, or referred to admissions, also needs review.
  const holds = await paymentHolds(db, applicationIds);
  const review = new Set([
    ...attempts.filter((a) => a.status === "mismatch").map((a) => a.applicationId),
    ...applicationIds.filter((id) => holdBlocksPayment(holds.get(id) ?? { state: "none" })),
  ]);
  for (const fee of fees) {
    const current = result.get(fee.applicationId);
    // The live fee wins over a cancelled one.
    if (current && fee.status === "cancelled") continue;
    let state: RegistrationPaymentState =
      fee.status === "settled" ? "paid" : fee.status === "outstanding" ? "unpaid" : fee.status;
    if (state === "unpaid" && review.has(fee.applicationId)) state = "review";
    else if (state === "unpaid" && open.has(fee.applicationId)) state = "processing";
    result.set(fee.applicationId, {
      state,
      amountMinor: fee.amountMinor,
      currency: fee.currency,
    });
  }
  return result;
}

export const applicationListSchema = z.strictObject({
  intakeId: id.optional(),
  offeringId: id.optional(),
  status: z.array(z.enum(applications.status.enumValues)).optional(),
  /* Reference, name, email or phone; part of any is enough. */
  search: z.string().trim().max(100).optional(),
  limit: z.int().min(1).max(200).default(50),
  offset: z.int().min(0).default(0),
});

/* Applications for review, newest first. Personal details only as needed for a list. */
export async function listApplications(ctx: AdminContext, input: unknown = {}) {
  const filter = parseInput(applicationListSchema, input);
  return adminRead(ctx, "academy.applications.read", async (db) => {
    const term = filter.search ? containsPattern(filter.search) : null;
    // Phones are stored as +254…; a local 07… search matches without its leading 0.
    const digits = filter.search?.replace(/\D/g, "").replace(/^0/, "") ?? "";
    const rows = await db
      .select({
        id: applications.id,
        reference: applications.reference,
        offeringId: applications.offeringId,
        status: applications.status,
        fullName: applications.fullName,
        submittedAt: applications.submittedAt,
        programme: programmes.name,
        intakeId: intakes.id,
        intakeName: intakes.name,
      })
      .from(applications)
      .innerJoin(intakeOfferings, eq(intakeOfferings.id, applications.offeringId))
      .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
      .innerJoin(intakes, eq(intakes.id, intakeOfferings.intakeId))
      .where(
        and(
          filter.intakeId ? eq(intakes.id, filter.intakeId) : undefined,
          filter.offeringId ? eq(applications.offeringId, filter.offeringId) : undefined,
          filter.status?.length ? inArray(applications.status, filter.status) : undefined,
          term
            ? or(
                ilike(applications.reference, term),
                ilike(applications.fullName, term),
                ilike(applications.email, term),
                digits.length >= 4 ? ilike(applications.phone, `%${digits}%`) : undefined,
              )
            : undefined,
        ),
      )
      .orderBy(desc(applications.submittedAt), desc(applications.id))
      .limit(filter.limit)
      .offset(filter.offset);
    const fees = await registrationPayment(
      db,
      rows.map((r) => r.id),
    );
    return rows.map(({ intakeId, intakeName, ...row }) => ({
      ...row,
      intake: { id: intakeId, name: intakeName },
      registrationFee: fees.get(row.id) ?? null,
    }));
  });
}

/* Decisions staff can take from each status (lapsing is automatic, never offered). */
const DECISIONS = {
  under_review: "start_review",
  waitlisted: "waitlist",
  accepted: "accept",
  rejected: "reject",
  withdrawn: "withdraw",
} as const;

/*
 * One application with the applicant's full details and balance. Viewing
 * personal data is itself recorded in the audit log.
 */
export async function getApplication(ctx: AdminContext, applicationId: unknown) {
  return adminTransaction(ctx, "academy.applications.read", async (tx, actor) => {
    const key = parseInput(id, applicationId);
    const [application] = await tx.select().from(applications).where(eq(applications.id, key));
    if (!application) throw notFound("Application");
    await recordAudit(tx, actor, {
      action: "application.viewed",
      entityType: "application",
      entityId: application.id,
    });
    const [offering] = await tx
      .select({
        programme: programmes.name,
        intakeId: intakes.id,
        intakeName: intakes.name,
        edition: editions.name,
        location: locations.name,
      })
      .from(intakeOfferings)
      .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
      .innerJoin(intakes, eq(intakes.id, intakeOfferings.intakeId))
      .innerJoin(editions, eq(editions.id, intakes.editionId))
      .innerJoin(locations, eq(locations.id, intakes.locationId))
      .where(eq(intakeOfferings.id, application.offeringId));
    /* What happened to this application, oldest first. Views are left out: there are many. */
    const history = await tx
      .select({
        id: auditEvents.id,
        occurredAt: auditEvents.occurredAt,
        actorKind: auditEvents.actorKind,
        actorEmail: auditEvents.actorEmail,
        action: auditEvents.action,
        data: auditEvents.data,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityType, "application"),
          eq(auditEvents.entityId, application.id),
          ne(auditEvents.action, "application.viewed"),
        ),
      )
      .orderBy(asc(auditEvents.occurredAt), asc(auditEvents.id))
      .limit(100);
    const fees = await registrationPayment(tx, [application.id]);
    const [enrollment] = await tx
      .select({
        id: enrollments.id,
        status: enrollments.status,
        enrolledAt: enrollments.enrolledAt,
        className: trainingClasses.name,
      })
      .from(enrollments)
      .leftJoin(trainingClasses, eq(trainingClasses.id, enrollments.trainingClassId))
      .where(eq(enrollments.applicationId, application.id));
    return {
      /* Only what staff need; the submission key and legacy fields stay internal. */
      application: {
        id: application.id,
        reference: application.reference,
        status: application.status,
        fullName: application.fullName,
        email: application.email,
        phone: application.phone,
        personId: application.personId,
        privacyNoticeVersion: application.privacyNoticeVersion,
        consentedAt: application.consentedAt,
        submittedAt: application.submittedAt,
        statusChangedAt: application.statusChangedAt,
        decidedAt: application.decidedAt,
        redactedAt: application.redactedAt,
      },
      offering: {
        programme: offering.programme,
        intake: { id: offering.intakeId, name: offering.intakeName },
        edition: offering.edition,
        location: offering.location,
      },
      registrationFee: fees.get(application.id) ?? null,
      offeringId: application.offeringId,
      enrollment: enrollment ?? null,
      decisions: APPLICATION_TRANSITIONS[application.status].flatMap((to) =>
        to in DECISIONS ? [DECISIONS[to as keyof typeof DECISIONS]] : [],
      ),
      balance: await applicationBalance(tx, application.id),
      /* Other applications in this programme offering with the same phone (families share). Never merged. */
      sharedPhone: application.phone
        ? await tx
            .select({ id: applications.id, reference: applications.reference })
            .from(applications)
            .where(
              and(
                eq(applications.offeringId, application.offeringId),
                eq(applications.phone, application.phone),
                ne(applications.id, application.id),
              ),
            )
        : [],
      /* An existing person with this email, offered to staff when accepting; never linked automatically. */
      personMatch: await findPersonByEmail(tx, application.email),
      history,
    };
  });
}

async function findPersonByEmail(tx: Database, email: string | null) {
  if (!email) return null;
  const [person] = await tx
    .select({ id: people.id, fullName: people.fullName })
    .from(people)
    .where(sql`lower(${people.email}) = ${email}`);
  return person ?? null;
}

export const decisionSchema = z.strictObject({
  applicationId: id,
  /* Internal note for the audit log. Never record sensitive personal data. */
  reason: optionalText,
  /*
   * Accepting only: which person record the applicant becomes. Required when
   * a person with the application's email already exists ("existing" links
   * to that person; "new" creates a separate one without the email, which
   * stays on the application). Otherwise a new person is created.
   */
  person: z.enum(["existing", "new"]).optional(),
});

async function transition(
  ctx: AdminContext,
  input: unknown,
  to: ApplicationStatus,
  extra?: (
    tx: Database,
    application: typeof applications.$inferSelect,
    actor: Actor,
    values: z.output<typeof decisionSchema>,
  ) => Promise<Partial<typeof applications.$inferInsert>>,
) {
  return adminTransaction(ctx, "academy.applications.review", async (tx, actor) => {
    const values = parseInput(decisionSchema, input);
    if (values.person && to !== "accepted") {
      throw validationFailed("A person choice applies only when accepting.");
    }
    const application = await lockApplication(tx, values.applicationId);
    assertTransition(application.status, to);
    const now = new Date();
    const changes = (await extra?.(tx, application, actor, values)) ?? {};
    const decided = to === "accepted" || to === "rejected";
    await tx
      .update(applications)
      .set({
        ...changes,
        status: to,
        statusChangedAt: now,
        ...(decided ? { decidedAt: now, decidedByAdminId: actor.adminUserId } : {}),
      })
      .where(eq(applications.id, application.id));
    await recordAudit(tx, actor, {
      action: `application.${to}`,
      entityType: "application",
      entityId: application.id,
      data: {
        from: application.status,
        reason: values.reason,
        ...(changes.personId && { personId: changes.personId, person: values.person ?? "new" }),
      },
    });
    return { id: application.id, status: to };
  });
}

export const startReview = (ctx: AdminContext, input: unknown) =>
  transition(ctx, input, "under_review");
export const waitlistApplication = (ctx: AdminContext, input: unknown) =>
  transition(ctx, input, "waitlisted");

/*
 * Closing an application frees any place it holds and cancels fees nothing
 * has been paid towards; fees with payments stay for a refund decision.
 */
async function closeOut(tx: Database, application: typeof applications.$inferSelect) {
  await tx
    .update(enrollments)
    .set({ status: "withdrawn", statusChangedAt: new Date() })
    .where(
      and(
        eq(enrollments.applicationId, application.id),
        inArray(enrollments.status, [...PLACE_HOLDING_STATUSES, "deferred"]),
      ),
    );
  await tx
    .update(feeObligations)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(feeObligations.applicationId, application.id),
        eq(feeObligations.status, "outstanding"),
        sql`NOT EXISTS (SELECT 1 FROM ${paymentAllocations} WHERE ${paymentAllocations.obligationId} = ${feeObligations.id} AND ${paymentAllocations.reversedAt} IS NULL)`,
      ),
    );
  return {};
}

export const rejectApplication = (ctx: AdminContext, input: unknown) =>
  transition(ctx, input, "rejected", closeOut);

/*
 * Acceptance needs the registration fee settled (a confirmed payment) or
 * waived by staff. The fee row is locked so a payment reversal cannot slip
 * in between this check and the decision. Applications without a
 * registration fee have nothing to confirm.
 */
async function assertRegistrationFeeConfirmed(tx: Database, applicationId: string) {
  const outstanding = await tx
    .select({ id: feeObligations.id })
    .from(feeObligations)
    .where(
      and(
        eq(feeObligations.applicationId, applicationId),
        eq(feeObligations.kind, "registration"),
        eq(feeObligations.status, "outstanding"),
      ),
    )
    .for("update");
  if (outstanding.length) {
    throw conflict(
      "The registration fee has not been confirmed yet. You can review this application, but it can be accepted only once the fee is paid or waived.",
      { reason: "registration_fee_unpaid" },
    );
  }
}

/*
 * Accepts an application and links it to a person. Nothing is merged
 * automatically: when someone with the same email is already on record, the
 * administrator must choose to link to them or keep the applicant separate,
 * and the choice is audited. Charges tuition if configured.
 */
export async function acceptApplication(ctx: AdminContext, input: unknown) {
  const chargeTuition = await getSetting(ctx.db, "applications.chargeTuitionOnAcceptance");
  return transition(ctx, input, "accepted", async (tx, application, _actor, values) => {
    await assertRegistrationFeeConfirmed(tx, application.id);
    const match = await findPersonByEmail(tx, application.email);
    let personId: string;
    if (match && values.person === "existing") {
      personId = match.id;
    } else if (match && values.person !== "new") {
      throw conflict(
        "Someone with this email address is already on record. Choose whether to link this applicant to them or keep them separate.",
        { reason: "person_choice_required", personId: match.id },
      );
    } else {
      if (!match && values.person === "existing") {
        throw conflict("No one with this email address is on record.", { reason: "no_match" });
      }
      const [person] = await tx
        .insert(people)
        .values({
          fullName: application.fullName!,
          // Emails identify one person record; a separate person sharing it keeps it on the application.
          email: match ? null : application.email,
          phone: application.phone,
        })
        .returning();
      personId = person.id;
    }
    if (chargeTuition) {
      const [{ intakeId }] = await tx
        .select({ intakeId: intakeOfferings.intakeId })
        .from(intakeOfferings)
        .where(eq(intakeOfferings.id, application.offeringId));
      await chargeFee(tx, application, intakeId, "tuition");
    }
    return { personId };
  });
}

/* Withdraws an application at the applicant's request. */
export const withdrawApplication = (ctx: AdminContext, input: unknown) =>
  transition(ctx, input, "withdrawn", closeOut);
