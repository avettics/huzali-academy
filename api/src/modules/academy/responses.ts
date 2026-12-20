import { z } from "zod";

import {
  applicationStatus,
  auditActorKind,
  classStatus,
  enrollmentStatus,
  obligationStatus,
  editionStatus,
  feeDefinitionStatus,
  feeKind,
  intakeStatus,
  offeringStatus,
  recordStatus,
} from "@/database/schema";

/*
 * Response contracts for the Academy administration endpoints, as the
 * client receives them (after JSON: timestamps are ISO strings, dates are
 * YYYY-MM-DD). The admin frontend generates its types from these. Strict
 * objects, so a column added to a table cannot reach the API's consumers
 * without being documented here first; outside production every response
 * is checked against its schema (src/http/route.ts).
 */
const timestamp = z.iso.datetime({ offset: true });
const nullableTimestamp = timestamp.nullable();
const date = z.iso.date();
const id = z.uuid();
const audit = { createdAt: timestamp, updatedAt: timestamp };

export const locationResponse = z.strictObject({
  id,
  name: z.string(),
  slug: z.string(),
  area: z.string().nullable(),
  city: z.string(),
  countryCode: z.string(),
  address: z.string().nullable(),
  timeZone: z.string(),
  status: z.enum(recordStatus.enumValues),
  archivedAt: nullableTimestamp,
  ...audit,
});

export const programmeResponse = z.strictObject({
  id,
  name: z.string(),
  slug: z.string(),
  summary: z.string().nullable(),
  status: z.enum(recordStatus.enumValues),
  archivedAt: nullableTimestamp,
  ...audit,
});

export const curriculumModuleResponse = z.strictObject({
  id,
  programmeId: id,
  title: z.string(),
  description: z.string().nullable(),
  position: z.number().int(),
  ...audit,
});

export const programmeDetailResponse = programmeResponse.extend({
  modules: z.array(curriculumModuleResponse),
});

export const editionResponse = z.strictObject({
  id,
  name: z.string(),
  sequence: z.number().int(),
  slug: z.string(),
  status: z.enum(editionStatus.enumValues),
  ...audit,
});

export const intakeListItemResponse = z.strictObject({
  id,
  name: z.string(),
  slug: z.string(),
  status: z.enum(intakeStatus.enumValues),
  enrollmentOpensOn: date.nullable(),
  enrollmentClosesOn: date.nullable(),
  capacity: z.number().int().nullable(),
  timeZone: z.string(),
  edition: z.strictObject({ id, name: z.string() }),
  location: z.strictObject({ id, name: z.string() }),
});

export const intakeResponse = z.strictObject({
  id,
  editionId: id,
  locationId: id,
  name: z.string(),
  slug: z.string(),
  timeZone: z.string(),
  enrollmentOpensOn: date.nullable(),
  enrollmentClosesOn: date.nullable(),
  capacity: z.number().int().nullable(),
  status: z.enum(intakeStatus.enumValues),
  statusChangedAt: nullableTimestamp,
  ...audit,
});

export const trainingClassResponse = z.strictObject({
  id,
  offeringId: id,
  name: z.string(),
  capacity: z.number().int().nullable(),
  startsOn: date.nullable(),
  endsOn: date.nullable(),
  scheduleNotes: z.string().nullable(),
  status: z.enum(classStatus.enumValues),
  ...audit,
});

export const feeResponse = z.strictObject({
  id,
  intakeId: id,
  offeringId: id.nullable(),
  kind: z.enum(feeKind.enumValues),
  amountMinor: z.number().int(),
  currency: z.string(),
  status: z.enum(feeDefinitionStatus.enumValues),
  replacesId: id.nullable(),
  endedAt: nullableTimestamp,
  ...audit,
});

export const intakeDetailResponse = z.strictObject({
  intake: intakeResponse,
  allowedTransitions: z.array(z.enum(intakeStatus.enumValues)),
  publishProblems: z.array(z.string()),
  offerings: z.array(
    z.strictObject({
      id,
      intakeId: id,
      programmeId: id,
      capacity: z.number().int().nullable(),
      status: z.enum(offeringStatus.enumValues),
      ...audit,
      programmeName: z.string(),
      placesTaken: z.number().int(),
      classes: z.array(trainingClassResponse),
    }),
  ),
  fees: z.array(feeResponse),
});

/* Admissions (src/modules/admissions/review.ts). */
const registrationFee = z
  .strictObject({
    state: z.enum(["none", "unpaid", "processing", "review", "paid", "waived", "cancelled"]),
    amountMinor: z.number().int(),
    currency: z.string(),
  })
  .nullable();

export const applicationListItemResponse = z.strictObject({
  id,
  reference: z.string(),
  offeringId: id,
  status: z.enum(applicationStatus.enumValues),
  /* Null once the application has been redacted. */
  fullName: z.string().nullable(),
  submittedAt: timestamp,
  programme: z.string(),
  intake: z.strictObject({ id, name: z.string() }),
  registrationFee,
});

export const applicationBalanceResponse = z.strictObject({
  obligations: z.array(
    z.strictObject({
      id,
      kind: z.enum(feeKind.enumValues),
      currency: z.string(),
      status: z.enum(obligationStatus.enumValues),
      amountMinor: z.number().int(),
      paidMinor: z.number().int(),
      outstandingMinor: z.number().int(),
    }),
  ),
  totals: z.record(
    z.string(),
    z.strictObject({
      outstandingMinor: z.number().int(),
      creditMinor: z.number().int(),
      refundedMinor: z.number().int(),
    }),
  ),
});

export const applicationDetailResponse = z.strictObject({
  application: z.strictObject({
    id,
    reference: z.string(),
    status: z.enum(applicationStatus.enumValues),
    fullName: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    personId: id.nullable(),
    privacyNoticeVersion: z.string(),
    consentedAt: timestamp,
    submittedAt: timestamp,
    statusChangedAt: nullableTimestamp,
    decidedAt: nullableTimestamp,
    redactedAt: nullableTimestamp,
  }),
  offering: z.strictObject({
    programme: z.string(),
    intake: z.strictObject({ id, name: z.string() }),
    edition: z.string(),
    location: z.string(),
  }),
  registrationFee,
  offeringId: id,
  enrollment: z
    .strictObject({
      id,
      status: z.enum(enrollmentStatus.enumValues),
      enrolledAt: nullableTimestamp,
      className: z.string().nullable(),
    })
    .nullable(),
  decisions: z.array(z.enum(["start_review", "waitlist", "accept", "reject", "withdraw"])),
  balance: applicationBalanceResponse,
  sharedPhone: z.array(z.strictObject({ id, reference: z.string() })),
  personMatch: z.strictObject({ id, fullName: z.string() }).nullable(),
  history: z.array(
    z.strictObject({
      id: z.number().int(),
      occurredAt: timestamp,
      actorKind: z.enum(auditActorKind.enumValues),
      actorEmail: z.string().nullable(),
      action: z.string(),
      data: z.record(z.string(), z.unknown()),
    }),
  ),
});

export const applicationDecisionResponse = z.strictObject({
  id,
  status: z.enum(applicationStatus.enumValues),
});

/* Enrolments (src/modules/enrollment/queries.ts). */
export const enrollmentListItemResponse = z.strictObject({
  id,
  status: z.enum(enrollmentStatus.enumValues),
  enrolledAt: nullableTimestamp,
  statusChangedAt: nullableTimestamp,
  offeringId: id,
  fullName: z.string(),
  programme: z.string(),
  application: z.strictObject({ id, reference: z.string() }),
  intake: z.strictObject({ id, name: z.string() }),
  trainingClass: z.strictObject({ id, name: z.string() }).nullable(),
});

export const classOptionResponse = z.strictObject({
  id,
  name: z.string(),
  status: z.enum(classStatus.enumValues),
  capacity: z.number().int().nullable(),
  startsOn: date.nullable(),
  taken: z.number().int(),
  /* Planned or running: can take students. */
  open: z.boolean(),
});
