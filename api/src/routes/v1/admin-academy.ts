import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { adminRoute, csvList, parseQuery } from "@/http/route";
import {
  createTrainingClass,
  createSchema as classCreateSchema,
  classFields,
  setTrainingClassStatus,
  updateTrainingClass,
} from "@/modules/academy/classes";
import {
  createEdition,
  editionSchema,
  listEditions,
  setEditionStatus,
  updateEdition,
} from "@/modules/academy/editions";
import { feeSchema, setFee, withdrawFee } from "@/modules/academy/fees";
import {
  assignProgramme,
  createIntake,
  createSchema as intakeCreateSchema,
  getIntakeForAdmin,
  listIntakes,
  offeringSchema,
  offeringUpdateSchema,
  removeOffering,
  settingsSchema as intakeSettingsSchema,
  transitionIntake,
  updateIntakeSettings,
  updateOffering,
} from "@/modules/academy/intakes";
import {
  archiveLocation,
  createLocation,
  createSchema as locationCreateSchema,
  listLocations,
  updateLocation,
  updateSchema as locationUpdateSchema,
} from "@/modules/academy/locations";
import {
  addCurriculumModule,
  archiveProgramme,
  createProgramme,
  getProgramme,
  listProgrammes,
  moduleSchema,
  programmeSchema,
  removeCurriculumModule,
  reorderCurriculumModules,
  updateCurriculumModule,
  updateProgramme,
} from "@/modules/academy/programmes";
import {
  acceptApplication,
  getApplication,
  listApplications,
  rejectApplication,
  startReview,
  waitlistApplication,
  withdrawApplication,
} from "@/modules/admissions/review";
import {
  assignClass,
  assignSchema,
  enrollApplicant,
  enrollSchema,
  setEnrollmentStatus,
  statusSchema as enrollmentStatusSchema,
} from "@/modules/enrollment/enrollments";
import {
  allocateSchema,
  allocateUnallocatedPayment,
  getApplicationBalance,
  reversePayment,
  reverseSchema,
  waiveObligation,
  waiveSchema,
} from "@/modules/finance/payments";
import {
  attemptListSchema,
  issueListSchema,
  listPaymentAttempts,
  listRecentPaymentAttempts,
  listReconciliationIssues,
  recheckPaymentAttempt,
  resolveReconciliationIssue,
  resolveSchema,
  checkApplicationRefunds,
  listApplicationRefunds,
  reopenApplicationPayment,
  reopenPaymentSchema,
} from "@/modules/payments/admin";
import type { PaystackClient } from "@/modules/payments/paystack";
import * as R from "@/modules/academy/responses";
import { listEnrollments, listOfferingClasses } from "@/modules/enrollment/queries";
import { validationFailed } from "@/shared/errors";

/* Online payment responses (see src/modules/payments/admin.ts). */
const attemptStatus = z.enum([
  "initializing",
  "pending",
  "unknown",
  "succeeded",
  "failed",
  "abandoned",
  "mismatch",
]);
const paymentAttemptResponse = z.strictObject({
  id: z.uuid(),
  reference: z.string(),
  mode: z.string(),
  status: attemptStatus,
  providerStatus: z.string().nullable(),
  amountMinor: z.int(),
  currency: z.string(),
  channel: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  resolvedAt: z.iso.datetime({ offset: true }).nullable(),
  lastCheckedAt: z.iso.datetime({ offset: true }).nullable(),
  checkCount: z.int(),
});
const issueOutcome = z.enum([
  "payment_reopened",
  "fee_not_outstanding",
  "refer_to_admissions",
  "payment_reversed",
  "acknowledged",
]);
const holdState = z.enum(["none", "review", "admissions", "reopened"]);
const paymentIssueResponse = z.strictObject({
  id: z.uuid(),
  kind: z.enum([
    "amount_mismatch",
    "currency_mismatch",
    "mode_mismatch",
    "duplicate_success",
    "paid_after_close",
    "provider_reversed",
    "refund_needs_attention",
    "refund_failed",
    "refund_unmatched",
    "dispute_opened",
    "dispute_resolved",
  ]),
  status: z.enum(["open", "resolved"]),
  applicationId: z.uuid(),
  applicationReference: z.string(),
  paymentAttemptId: z.uuid(),
  paymentId: z.uuid().nullable(),
  refundId: z.uuid().nullable(),
  disputeId: z.uuid().nullable(),
  details: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime({ offset: true }),
  resolvedAt: z.iso.datetime({ offset: true }).nullable(),
  resolutionNote: z.string().nullable(),
  resolutionOutcome: issueOutcome.nullable(),
  /* The outcomes staff may choose when resolving this issue. */
  outcomes: z.array(issueOutcome),
});

const when = z.iso.datetime({ offset: true });
const refundsResponse = z.strictObject({
  payments: z.array(
    z.strictObject({
      id: z.uuid(),
      reference: z.string().nullable(),
      method: z.string(),
      status: z.enum(["pending", "confirmed", "failed", "reversed", "refunded"]),
      amountMinor: z.int(),
      currency: z.string(),
      receivedAt: when.nullable(),
      createdAt: when,
      refundedMinor: z.int(),
      pendingRefundMinor: z.int(),
      remainingMinor: z.int(),
      allocatedMinor: z.int(),
      unallocatedMinor: z.int(),
      openIssues: z.int(),
    }),
  ),
  hold: z.strictObject({ state: holdState, paymentDueAt: when.nullable() }),
  refunds: z.array(
    z.strictObject({
      id: z.uuid(),
      paymentId: z.uuid(),
      providerRefundId: z.string(),
      amountMinor: z.int(),
      currency: z.string(),
      status: z.enum(["pending", "processing", "needs_attention", "failed", "processed"]),
      providerStatus: z.string(),
      refundedAt: when.nullable(),
      appliedAt: when.nullable(),
      lastCheckedAt: when,
      createdAt: when,
    }),
  ),
  disputes: z.array(
    z.strictObject({
      id: z.uuid(),
      paymentId: z.uuid(),
      providerDisputeId: z.string(),
      status: z.string(),
      resolution: z.string().nullable(),
      refundAmountMinor: z.int().nullable(),
      currency: z.string().nullable(),
      dueAt: when.nullable(),
      resolvedAt: when.nullable(),
      lastCheckedAt: when,
      createdAt: when,
    }),
  ),
});

/* Protected Academy administration: /v1/admin/academy. */
export function adminAcademyRoutes(
  app: FastifyInstance,
  deps: { paystack: PaystackClient | null } = { paystack: null },
) {
  const T = {
    locations: ["Admin · Academy · Locations"],
    programmes: ["Admin · Academy · Programmes"],
    curriculum: ["Admin · Academy · Curriculum"],
    editions: ["Admin · Academy · Editions"],
    intakes: ["Admin · Academy · Intakes"],
    fees: ["Admin · Academy · Fees"],
    classes: ["Admin · Academy · Classes"],
    applications: ["Admin · Academy · Applications"],
    enrollments: ["Admin · Academy · Enrolments"],
    payments: ["Admin · Academy · Payments"],
  };
  const omit = <S extends z.ZodObject>(schema: S, key: string) =>
    schema.omit({ [key]: true } as never);

  // Locations
  adminRoute(app, {
    method: "GET",
    url: "/locations",
    tags: T.locations,
    summary: "List locations",
    response: z.array(R.locationResponse),
    permission: "academy.locations.manage",
    handler: ({ ctx }) => listLocations(ctx),
  });
  adminRoute(app, {
    method: "POST",
    url: "/locations",
    tags: T.locations,
    status: 201,
    summary: "Create a location",
    response: R.locationResponse,
    permission: "academy.locations.manage",
    body: locationCreateSchema,
    handler: ({ ctx, body }) => createLocation(ctx, body),
  });
  adminRoute(app, {
    method: "PATCH",
    url: "/locations/:locationId",
    uuidParams: ["locationId"],
    tags: T.locations,
    summary: "Update a location",
    response: R.locationResponse,
    permission: "academy.locations.manage",
    body: locationUpdateSchema,
    handler: ({ ctx, params, body }) => updateLocation(ctx, params.locationId, body),
  });
  adminRoute(app, {
    method: "POST",
    url: "/locations/:locationId/archive",
    uuidParams: ["locationId"],
    tags: T.locations,
    summary: "Archive a location",
    response: R.locationResponse,
    description: "Refused while a published or suspended intake uses it.",
    permission: "academy.locations.manage",
    handler: ({ ctx, params }) => archiveLocation(ctx, params.locationId),
  });

  // Programmes and curriculum
  adminRoute(app, {
    method: "GET",
    url: "/programmes",
    tags: T.programmes,
    summary: "List programmes",
    response: z.array(R.programmeResponse),
    permission: "academy.programmes.manage",
    handler: ({ ctx }) => listProgrammes(ctx),
  });
  adminRoute(app, {
    method: "POST",
    url: "/programmes",
    tags: T.programmes,
    status: 201,
    summary: "Create a programme",
    response: R.programmeResponse,
    permission: "academy.programmes.manage",
    body: programmeSchema,
    handler: ({ ctx, body }) => createProgramme(ctx, body),
  });
  adminRoute(app, {
    method: "GET",
    url: "/programmes/:programmeId",
    uuidParams: ["programmeId"],
    tags: T.programmes,
    summary: "Get a programme with its curriculum",
    response: R.programmeDetailResponse,
    permission: "academy.programmes.manage",
    handler: ({ ctx, params }) => getProgramme(ctx, params.programmeId),
  });
  adminRoute(app, {
    method: "PATCH",
    url: "/programmes/:programmeId",
    uuidParams: ["programmeId"],
    tags: T.programmes,
    summary: "Update a programme",
    response: R.programmeResponse,
    permission: "academy.programmes.manage",
    body: programmeSchema.partial(),
    handler: ({ ctx, params, body }) => updateProgramme(ctx, params.programmeId, body),
  });
  adminRoute(app, {
    method: "POST",
    url: "/programmes/:programmeId/archive",
    uuidParams: ["programmeId"],
    tags: T.programmes,
    summary: "Archive a programme",
    response: R.programmeResponse,
    permission: "academy.programmes.manage",
    handler: ({ ctx, params }) => archiveProgramme(ctx, params.programmeId),
  });
  adminRoute(app, {
    method: "POST",
    url: "/programmes/:programmeId/curriculum",
    uuidParams: ["programmeId"],
    tags: T.curriculum,
    status: 201,
    summary: "Add a curriculum module",
    response: R.curriculumModuleResponse,
    permission: "academy.programmes.manage",
    body: moduleSchema,
    handler: ({ ctx, params, body }) => addCurriculumModule(ctx, params.programmeId, body),
  });
  adminRoute(app, {
    method: "PUT",
    url: "/programmes/:programmeId/curriculum/order",
    uuidParams: ["programmeId"],
    tags: T.curriculum,
    summary: "Reorder curriculum modules",
    permission: "academy.programmes.manage",
    body: z.object({ moduleIds: z.array(z.uuid()) }),
    handler: ({ ctx, params, body }) =>
      reorderCurriculumModules(
        ctx,
        params.programmeId,
        (body as { moduleIds?: unknown })?.moduleIds,
      ),
  });
  adminRoute(app, {
    method: "PATCH",
    url: "/curriculum/:moduleId",
    uuidParams: ["moduleId"],
    tags: T.curriculum,
    summary: "Update a curriculum module",
    response: R.curriculumModuleResponse,
    permission: "academy.programmes.manage",
    body: moduleSchema.partial(),
    handler: ({ ctx, params, body }) => updateCurriculumModule(ctx, params.moduleId, body),
  });
  adminRoute(app, {
    method: "DELETE",
    url: "/curriculum/:moduleId",
    uuidParams: ["moduleId"],
    tags: T.curriculum,
    status: 204,
    summary: "Remove a curriculum module",
    permission: "academy.programmes.manage",
    handler: ({ ctx, params }) => removeCurriculumModule(ctx, params.moduleId),
  });

  // Editions
  adminRoute(app, {
    method: "GET",
    url: "/editions",
    tags: T.editions,
    summary: "List editions",
    response: z.array(R.editionResponse),
    permission: "academy.editions.manage",
    handler: ({ ctx }) => listEditions(ctx),
  });
  adminRoute(app, {
    method: "POST",
    url: "/editions",
    tags: T.editions,
    status: 201,
    summary: "Create an edition",
    response: R.editionResponse,
    permission: "academy.editions.manage",
    body: editionSchema,
    handler: ({ ctx, body }) => createEdition(ctx, body),
  });
  adminRoute(app, {
    method: "PATCH",
    url: "/editions/:editionId",
    uuidParams: ["editionId"],
    tags: T.editions,
    summary: "Update an edition",
    response: R.editionResponse,
    permission: "academy.editions.manage",
    body: editionSchema.partial(),
    handler: ({ ctx, params, body }) => updateEdition(ctx, params.editionId, body),
  });
  adminRoute(app, {
    method: "POST",
    url: "/editions/:editionId/status",
    uuidParams: ["editionId"],
    tags: T.editions,
    summary: "Change an edition's status",
    response: R.editionResponse,
    permission: "academy.editions.manage",
    body: z.object({ status: z.enum(["active", "completed", "archived"]) }),
    handler: ({ ctx, params, body }) =>
      setEditionStatus(ctx, params.editionId, (body as { status?: unknown })?.status),
  });

  // Intakes and programme offerings
  adminRoute(app, {
    method: "GET",
    url: "/intakes",
    tags: T.intakes,
    summary: "List intakes",
    response: z.array(R.intakeListItemResponse),
    permission: "academy.intakes.manage",
    handler: ({ ctx }) => listIntakes(ctx),
  });
  adminRoute(app, {
    method: "POST",
    url: "/intakes",
    tags: T.intakes,
    status: 201,
    summary: "Create an intake",
    response: R.intakeResponse,
    permission: "academy.intakes.manage",
    body: intakeCreateSchema,
    handler: ({ ctx, body }) => createIntake(ctx, body),
  });
  adminRoute(app, {
    method: "GET",
    url: "/intakes/:intakeId",
    uuidParams: ["intakeId"],
    tags: T.intakes,
    summary: "Get an intake with its programme offerings, classes, fees and places taken",
    response: R.intakeDetailResponse,
    permission: "academy.intakes.manage",
    handler: ({ ctx, params }) => getIntakeForAdmin(ctx, params.intakeId),
  });
  adminRoute(app, {
    method: "PATCH",
    url: "/intakes/:intakeId",
    uuidParams: ["intakeId"],
    tags: T.intakes,
    summary: "Update intake settings (dates, capacity, time zone)",
    permission: "academy.intakes.manage",
    body: intakeSettingsSchema,
    handler: ({ ctx, params, body }) => updateIntakeSettings(ctx, params.intakeId, body),
  });
  adminRoute(app, {
    method: "POST",
    url: "/intakes/:intakeId/transitions",
    uuidParams: ["intakeId"],
    tags: T.intakes,
    summary: "Publish, suspend, close or cancel an intake",
    permission: "academy.intakes.publish",
    body: z.object({ status: z.enum(["published", "suspended", "closed", "cancelled"]) }),
    handler: ({ ctx, params, body }) =>
      transitionIntake(ctx, params.intakeId, (body as { status?: unknown })?.status),
  });
  adminRoute(app, {
    method: "POST",
    url: "/intakes/:intakeId/offerings",
    uuidParams: ["intakeId"],
    tags: T.intakes,
    status: 201,
    summary: "Offer a programme in an intake",
    permission: "academy.intakes.manage",
    body: offeringSchema,
    handler: ({ ctx, params, body }) => assignProgramme(ctx, params.intakeId, body),
  });
  adminRoute(app, {
    method: "PATCH",
    url: "/offerings/:offeringId",
    uuidParams: ["offeringId"],
    tags: T.intakes,
    summary: "Update a programme offering (capacity, open/closed)",
    permission: "academy.intakes.manage",
    body: offeringUpdateSchema,
    handler: ({ ctx, params, body }) => updateOffering(ctx, params.offeringId, body),
  });
  adminRoute(app, {
    method: "DELETE",
    url: "/offerings/:offeringId",
    uuidParams: ["offeringId"],
    tags: T.intakes,
    status: 204,
    summary: "Remove a programme from a draft intake",
    permission: "academy.intakes.manage",
    handler: ({ ctx, params }) => removeOffering(ctx, params.offeringId),
  });

  // Fees
  adminRoute(app, {
    method: "POST",
    url: "/fees",
    tags: T.fees,
    status: 201,
    summary: "Set a registration or tuition fee",
    description: "Supersedes the current fee; fees already charged keep their amount.",
    permission: "academy.fees.manage",
    body: feeSchema,
    handler: ({ ctx, body }) => setFee(ctx, body),
  });
  adminRoute(app, {
    method: "POST",
    url: "/fees/:feeId/withdraw",
    uuidParams: ["feeId"],
    tags: T.fees,
    summary: "Withdraw a fee",
    permission: "academy.fees.manage",
    handler: ({ ctx, params }) => withdrawFee(ctx, params.feeId),
  });
  adminRoute(app, {
    method: "POST",
    url: "/obligations/:obligationId/waiver",
    uuidParams: ["obligationId"],
    tags: T.fees,
    summary: "Waive a fee an applicant owes",
    description: "Only when nothing has been paid towards it.",
    permission: "academy.fees.manage",
    body: omit(waiveSchema, "obligationId"),
    handler: ({ ctx, params, body }) =>
      waiveObligation(ctx, { ...(body as object), obligationId: params.obligationId }),
  });

  // Classes
  adminRoute(app, {
    method: "POST",
    url: "/offerings/:offeringId/classes",
    uuidParams: ["offeringId"],
    tags: T.classes,
    status: 201,
    summary: "Create a class",
    response: R.trainingClassResponse,
    permission: "academy.intakes.manage",
    body: classCreateSchema,
    handler: ({ ctx, params, body }) => createTrainingClass(ctx, params.offeringId, body),
  });
  adminRoute(app, {
    method: "PATCH",
    url: "/classes/:classId",
    uuidParams: ["classId"],
    tags: T.classes,
    summary: "Update a class",
    response: R.trainingClassResponse,
    permission: "academy.intakes.manage",
    body: z.strictObject(classFields).partial(),
    handler: ({ ctx, params, body }) => updateTrainingClass(ctx, params.classId, body),
  });
  adminRoute(app, {
    method: "POST",
    url: "/classes/:classId/status",
    uuidParams: ["classId"],
    tags: T.classes,
    summary: "Change a class's status",
    permission: "academy.intakes.manage",
    body: z.object({ status: z.enum(["active", "completed", "cancelled"]) }),
    handler: ({ ctx, params, body }) =>
      setTrainingClassStatus(ctx, params.classId, (body as { status?: unknown })?.status),
  });

  // Applications (admissions)
  const applicationQuery = z.object({
    intakeId: z.uuid().optional(),
    offeringId: z.uuid().optional(),
    search: z.string().max(100).optional(),
    status: csvList,
    limit: z.coerce.number().int().optional(),
    offset: z.coerce.number().int().optional(),
  });
  adminRoute(app, {
    method: "GET",
    url: "/applications",
    tags: T.applications,
    summary: "List applications, newest first",
    description:
      "Filter by `intakeId`, `offeringId`, `status` (comma-separated or repeated) and `search` (reference, name, email or phone). Paginate with `limit` (≤ 200, default 50) and `offset`.",
    permission: "academy.applications.read",
    query: applicationQuery,
    response: z.array(R.applicationListItemResponse),
    handler: ({ ctx, query }) =>
      listApplications(
        ctx,
        Object.fromEntries(
          Object.entries(parseQuery(applicationQuery, query)).filter(([, v]) => v !== undefined),
        ),
      ),
  });
  adminRoute(app, {
    method: "GET",
    url: "/applications/:applicationId",
    uuidParams: ["applicationId"],
    tags: T.applications,
    summary: "Get an application with the applicant's details and balance",
    description: "Each view of personal details is recorded in the audit log.",
    permission: "academy.applications.read",
    response: R.applicationDetailResponse,
    handler: ({ ctx, params }) => getApplication(ctx, params.applicationId),
  });
  const decisions = {
    start_review: startReview,
    waitlist: waitlistApplication,
    accept: acceptApplication,
    reject: rejectApplication,
    withdraw: withdrawApplication,
  } as const;
  adminRoute(app, {
    method: "POST",
    url: "/applications/:applicationId/decisions",
    uuidParams: ["applicationId"],
    tags: T.applications,
    summary: "Move an application through review",
    description:
      "`accept` links the applicant to a person record and charges tuition if configured; `reject` and `withdraw` cancel unpaid fees and free any place.",
    permission: "academy.applications.review",
    body: z.object({
      decision: z.enum(["start_review", "waitlist", "accept", "reject", "withdraw"]),
      reason: z.string().max(2000).nullish(),
      /* Accepting only, when someone with the same email is on record: link to them or keep separate. */
      person: z.enum(["existing", "new"]).optional(),
    }),
    response: R.applicationDecisionResponse,
    handler: ({ ctx, params, body }) => {
      const { decision, reason, person } = (body ?? {}) as {
        decision?: keyof typeof decisions;
        reason?: unknown;
        person?: unknown;
      };
      const act = decision && Object.hasOwn(decisions, decision) ? decisions[decision] : null;
      if (!act)
        throw validationFailed("Choose a valid decision.", {
          issues: [{ path: "decision", message: "Invalid decision." }],
        });
      return act(ctx, {
        applicationId: params.applicationId,
        reason,
        ...(person === undefined ? {} : { person }),
      });
    },
  });
  adminRoute(app, {
    method: "GET",
    url: "/applications/:applicationId/balance",
    uuidParams: ["applicationId"],
    tags: T.payments,
    summary: "Fees owed and paid for an application",
    permission: "academy.payments.manage",
    response: R.applicationBalanceResponse,
    handler: ({ ctx, params }) => getApplicationBalance(ctx, params.applicationId),
  });

  // Enrolments
  const enrollmentQuery = z.object({
    intakeId: z.uuid().optional(),
    search: z.string().max(100).optional(),
    status: csvList,
    limit: z.coerce.number().int().optional(),
    offset: z.coerce.number().int().optional(),
  });
  adminRoute(app, {
    method: "GET",
    url: "/enrollments",
    tags: T.enrollments,
    summary: "List enrolled students, most recent first",
    description:
      "Filter by `intakeId`, `status` (comma-separated or repeated) and `search` (student name or application reference). Paginate with `limit` (≤ 200, default 100) and `offset`.",
    permission: "academy.enrollments.manage",
    query: enrollmentQuery,
    response: z.array(R.enrollmentListItemResponse),
    handler: ({ ctx, query }) =>
      listEnrollments(
        ctx,
        Object.fromEntries(
          Object.entries(parseQuery(enrollmentQuery, query)).filter(([, v]) => v !== undefined),
        ),
      ),
  });
  adminRoute(app, {
    method: "GET",
    url: "/offerings/:offeringId/class-options",
    uuidParams: ["offeringId"],
    tags: T.enrollments,
    summary: "Classes a student of this programme offering can join",
    description: "With places taken. Capacity is checked again when the change is made.",
    permission: "academy.enrollments.manage",
    response: z.array(R.classOptionResponse),
    handler: ({ ctx, params }) => listOfferingClasses(ctx, params.offeringId),
  });
  adminRoute(app, {
    method: "POST",
    url: "/enrollments",
    tags: T.enrollments,
    status: 201,
    summary: "Enrol an accepted applicant",
    description:
      "Requires the configured fees to be paid and a free place at intake, programme and class level.",
    permission: "academy.enrollments.manage",
    body: enrollSchema,
    handler: ({ ctx, body }) => enrollApplicant(ctx, body),
  });
  adminRoute(app, {
    method: "PUT",
    url: "/enrollments/:enrollmentId/class",
    uuidParams: ["enrollmentId"],
    tags: T.enrollments,
    summary: "Assign or remove a student's class",
    permission: "academy.enrollments.manage",
    body: omit(assignSchema, "enrollmentId"),
    handler: ({ ctx, params, body }) =>
      assignClass(ctx, { ...(body as object), enrollmentId: params.enrollmentId }),
  });
  adminRoute(app, {
    method: "POST",
    url: "/enrollments/:enrollmentId/status",
    uuidParams: ["enrollmentId"],
    tags: T.enrollments,
    summary: "Change an enrolment's status",
    permission: "academy.enrollments.manage",
    body: omit(enrollmentStatusSchema, "enrollmentId"),
    handler: ({ ctx, params, body }) =>
      setEnrollmentStatus(ctx, { ...(body as object), enrollmentId: params.enrollmentId }),
  });

  // Payments
  adminRoute(app, {
    method: "GET",
    url: "/applications/:applicationId/payment-attempts",
    uuidParams: ["applicationId"],
    tags: T.payments,
    summary: "An application's online payment attempts",
    permission: "academy.payments.manage",
    response: z.array(paymentAttemptResponse),
    handler: ({ ctx, params }) => listPaymentAttempts(ctx, params.applicationId),
  });
  adminRoute(app, {
    method: "GET",
    url: "/payment-attempts",
    tags: T.payments,
    summary: "Recent online payments",
    description: "The latest 200 checkout attempts across applications, newest first.",
    permission: "academy.payments.manage",
    query: attemptListSchema,
    response: z.array(
      paymentAttemptResponse.extend({
        applicationId: z.uuid(),
        applicationReference: z.string(),
        purpose: z.enum(["registration", "tuition"]),
      }),
    ),
    handler: ({ ctx, query }) => listRecentPaymentAttempts(ctx, query),
  });
  adminRoute(app, {
    method: "POST",
    url: "/payment-attempts/:attemptId/check",
    uuidParams: ["attemptId"],
    tags: T.payments,
    summary: "Re-check with Paystack",
    description:
      "Verifies the attempt with Paystack now and records what Paystack reports. There is no way to mark a payment as paid by hand.",
    permission: "academy.payments.manage",
    response: z.strictObject({ id: z.uuid(), status: attemptStatus }),
    handler: ({ ctx, params }) => recheckPaymentAttempt(ctx, deps.paystack, params.attemptId),
  });
  adminRoute(app, {
    method: "GET",
    url: "/payment-issues",
    tags: T.payments,
    summary: "Payment issues needing staff attention",
    description:
      "Mismatched amounts, duplicate payments, payments after an application or intake closed, refunds and disputes. Open issues by default.",
    permission: "academy.payments.manage",
    query: issueListSchema,
    response: z.array(paymentIssueResponse),
    handler: ({ ctx, query }) => listReconciliationIssues(ctx, query),
  });
  adminRoute(app, {
    method: "POST",
    url: "/payment-issues/:issueId/resolution",
    uuidParams: ["issueId"],
    tags: T.payments,
    summary: "Record how a payment issue was dealt with",
    description:
      "Records the outcome staff chose (one of the issue's `outcomes`) and a note. Changes no money, application or enrolment. For a refund issue the outcome decides the applicant's payment: payment_reopened lets them pay what is owed in a new payment window; refer_to_admissions keeps payment closed and the application from lapsing until admissions decide; fee_not_outstanding when nothing is owed. Refunds are made in the Paystack dashboard and reconciled automatically.",
    permission: "academy.payments.manage",
    body: omit(resolveSchema, "issueId"),
    response: z.strictObject({
      id: z.uuid(),
      status: z.literal("resolved"),
      outcome: issueOutcome,
      paymentHold: holdState,
    }),
    handler: ({ ctx, params, body }) =>
      resolveReconciliationIssue(ctx, { ...(body as object), issueId: params.issueId }),
  });
  adminRoute(app, {
    method: "GET",
    url: "/applications/:applicationId/refunds",
    uuidParams: ["applicationId"],
    tags: T.payments,
    summary: "An application's refunds and disputes",
    description:
      "As reported by Paystack's Refund and Dispute APIs. A processed refund is applied once: the payment counts for less and any fee it no longer covers is outstanding again.",
    permission: "academy.payments.manage",
    response: refundsResponse,
    handler: ({ ctx, params }) => listApplicationRefunds(ctx, params.applicationId),
  });
  adminRoute(app, {
    method: "POST",
    url: "/applications/:applicationId/refunds/check",
    uuidParams: ["applicationId"],
    tags: T.payments,
    summary: "Check refunds and disputes with Paystack",
    description:
      "Looks up the refunds and known disputes of the application's online payments with Paystack now and records what Paystack reports. Reads only: refunds cannot be started here.",
    permission: "academy.payments.manage",
    response: z.strictObject({
      id: z.uuid(),
      payments: z.int(),
      refunds: z.int(),
      disputes: z.int(),
    }),
    handler: ({ ctx, params }) => checkApplicationRefunds(ctx, deps.paystack, params.applicationId),
  });
  adminRoute(app, {
    method: "POST",
    url: "/payments/:paymentId/reversal",
    uuidParams: ["paymentId"],
    tags: T.payments,
    summary: "Reverse a confirmed payment",
    description: "Allocations are marked reversed, never deleted.",
    permission: "academy.payments.manage",
    body: omit(reverseSchema, "paymentId"),
    handler: ({ ctx, params, body }) =>
      reversePayment(ctx, { ...(body as object), paymentId: params.paymentId }),
  });
  adminRoute(app, {
    method: "POST",
    url: "/payments/:paymentId/allocations",
    uuidParams: ["paymentId"],
    tags: T.payments,
    summary: "Allocate a payment's unallocated money to a fee",
    description:
      "Staff allocate money a confirmed payment holds but no fee uses (for example a second payment) to an outstanding fee of the same application, up to what the payment still has and what the fee still owes. Never automatic. Refused while a refund or dispute of the payment is open. The original records are kept: an existing allocation of the payment to the same fee is replaced by a combined one, never edited. Send a new requestKey per request: a retry with the same key returns the first result and changes nothing.",
    permission: "academy.payments.manage",
    body: omit(allocateSchema, "paymentId"),
    response: z.strictObject({
      allocationId: z.uuid(),
      /* What this request added. */
      amountMinor: z.int(),
      /* The payment's allocation to the fee now (with any earlier one it replaced). */
      allocatedMinor: z.int(),
      replayed: z.boolean(),
    }),
    handler: ({ ctx, params, body }) =>
      allocateUnallocatedPayment(ctx, { ...(body as object), paymentId: params.paymentId }),
  });
  adminRoute(app, {
    method: "POST",
    url: "/applications/:applicationId/payment/reopen",
    uuidParams: ["applicationId"],
    tags: T.payments,
    summary: "Reopen payment after a referral to admissions",
    description:
      "For an application whose payment was referred to admissions: lets the applicant pay the registration fee they still owe, in a new payment window. Refused while a payment attempt is in progress or the fee is not owed. Changes no application or enrolment status.",
    permission: "academy.payments.manage",
    body: omit(reopenPaymentSchema, "applicationId"),
    response: z.strictObject({
      id: z.uuid(),
      paymentHold: holdState,
      paymentDueAt: when,
    }),
    handler: ({ ctx, params, body }) =>
      reopenApplicationPayment(ctx, { ...(body as object), applicationId: params.applicationId }),
  });
}
