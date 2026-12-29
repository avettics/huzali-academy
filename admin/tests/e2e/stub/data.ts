import type {
  AdminInvitation,
  AdminUser,
  ApplicationDetail,
  ApplicationListItem,
  ApplicationRefunds,
  ApplicationStatus,
  ClassOption,
  Edition,
  EnquiryDetail,
  EnquiryListItem,
  EnrollmentListItem,
  IntakeDetail,
  IntakeListItem,
  Location,
  PaymentAttempt,
  PaymentIssue,
  ProgrammeDetail,
  SupportDetail,
  SupportListItem,
  SupportSummary,
} from "../../../lib/api/types.ts";
import type { AuditEvent } from "../../../lib/administration/audit.ts";
import type { SettingEntry } from "../../../lib/administration/settings.ts";
import type { Overview } from "../../../lib/dashboard/attention.ts";
import type { Permission } from "../../../lib/permissions/permissions.ts";

/*
 * SYNTHETIC RECORDS ONLY. Invented people at example.test, invented
 * references and amounts. The types come from the API's own contract, so a
 * contract change that breaks a screen breaks this file first.
 */

/* Every permission, with the description the API gives it. */
export const PERMISSIONS: Record<Permission, string> = {
  "academy.locations.manage": "Manage training locations.",
  "academy.programmes.manage": "Manage programmes and curricula.",
  "academy.editions.manage": "Manage Academy editions.",
  "academy.intakes.manage": "Configure intakes, programme offerings, capacities and classes.",
  "academy.intakes.publish": "Publish, suspend, close and cancel intakes.",
  "academy.fees.manage": "Set and withdraw fees, waive fees.",
  "academy.applications.read": "View applications and applicants' personal details.",
  "academy.applications.review": "Review applications and record admission decisions.",
  "academy.payments.manage": "View payments, re-check them with Paystack and resolve payment issues.",
  "academy.enrollments.manage": "Enrol accepted applicants and manage enrolments and classes.",
  "platform.enquiries.manage": "Read and follow up website enquiries.",
  "platform.settings.manage": "Change operational settings.",
  "platform.support.manage": "View support contributions and check them with Paystack.",
  "platform.audit.read": "Read the audit log.",
  "platform.users.manage": "Invite administrators and manage their permissions.",
};
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/* A readable, valid UUID: kind 1, number 12 -> 00000001-0000-4000-8000-000000000012. */
export const id = (kind: number, n: number) => `0000000${kind}-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ADMIN_ID = id(9, 1);
const at = (day: number, hour = 9) => new Date(Date.UTC(2026, 10, day, hour)).toISOString();
const created = { createdAt: at(1), updatedAt: at(2) };

export type World = ReturnType<typeof makeWorld>;

export function makeWorld(applicationCount = 47) {
  const locations: Location[] = [
    {
      id: id(1, 1),
      name: "Example Centre",
      slug: "example-centre",
      area: "Example Area",
      city: "Nairobi",
      countryCode: "KE",
      address: "1 Example Road",
      timeZone: "Africa/Nairobi",
      status: "active",
      archivedAt: null,
      ...created,
    },
  ];
  const editions: Edition[] = [
    { id: id(2, 1), name: "Example Edition", sequence: 3, slug: "example-edition", status: "active", ...created },
    { id: id(2, 2), name: "Earlier Edition", sequence: 2, slug: "earlier-edition", status: "completed", ...created },
  ];
  const programmes: ProgrammeDetail[] = ["Example Tailoring", "Example Baking", "Example Computing"].map((name, i) => ({
    id: id(3, i + 1),
    name,
    slug: name.toLowerCase().replace(" ", "-"),
    summary: "A synthetic programme for tests.",
    status: "active",
    archivedAt: null,
    ...created,
    modules: ["Introduction", "Practice"].map((title, m) => ({
      id: id(3, (i + 1) * 10 + m),
      programmeId: id(3, i + 1),
      title,
      description: null,
      position: m + 1,
      ...created,
    })),
  }));
  const intake: IntakeDetail = {
    intake: {
      id: id(4, 1),
      editionId: editions[0].id,
      locationId: locations[0].id,
      name: "Example Intake",
      slug: "example-intake",
      timeZone: "Africa/Nairobi",
      enrollmentOpensOn: "2026-11-01",
      enrollmentClosesOn: "2027-06-30",
      capacity: 40,
      status: "published",
      statusChangedAt: at(3),
      ...created,
    },
    allowedTransitions: ["suspended", "closed", "cancelled"],
    publishProblems: [],
    offerings: programmes.slice(0, 2).map((p, i) => ({
      id: id(5, i + 1),
      intakeId: id(4, 1),
      programmeId: p.id,
      capacity: 20,
      status: "open",
      programmeName: p.name,
      placesTaken: 4 + i,
      ...created,
      classes: [
        {
          id: id(5, 10 + i),
          offeringId: id(5, i + 1),
          name: "Morning class",
          capacity: 12,
          startsOn: "2027-07-05",
          endsOn: "2027-12-10",
          scheduleNotes: "Monday to Friday, 9:00 to 12:00",
          status: "planned",
          ...created,
        },
      ],
    })),
    fees: [
      {
        id: id(5, 50),
        intakeId: id(4, 1),
        offeringId: null,
        kind: "registration",
        amountMinor: 100_000,
        currency: "KES",
        status: "active",
        replacesId: null,
        endedAt: null,
        ...created,
      },
    ],
  };
  const statuses: ApplicationStatus[] = ["submitted", "under_review", "waitlisted", "accepted", "rejected"];
  const applications: ApplicationListItem[] = Array.from({ length: applicationCount }, (_, i) => {
    const n = applicationCount - i;
    return {
      id: id(6, n),
      reference: `HZ-TEST-${String(n).padStart(4, "0")}`,
      offeringId: id(5, (n % 2) + 1),
      status: statuses[n % statuses.length],
      fullName: `Applicant ${String(n).padStart(2, "0")}`,
      submittedAt: at(1 + (n % 27), n % 12),
      programme: programmes[n % 2].name,
      intake: { id: id(4, 1), name: "Example Intake" },
      registrationFee: { state: n % 3 ? "paid" : "unpaid", amountMinor: 100_000, currency: "KES" },
    };
  });
  const details = new Map<string, ApplicationDetail>();
  const attempts: PaymentAttempt[] = applications.slice(0, 30).map((a, i) => ({
    id: id(7, i + 1),
    reference: `hz_test_${String(i + 1).padStart(4, "0")}`,
    mode: "test",
    status: i % 4 === 1 ? "pending" : "succeeded",
    providerStatus: i % 4 === 1 ? "ongoing" : "success",
    amountMinor: 100_000,
    currency: "KES",
    channel: "mobile_money",
    createdAt: a.submittedAt,
    resolvedAt: null,
    lastCheckedAt: a.submittedAt,
    checkCount: 1,
    applicationId: a.id,
    applicationReference: a.reference,
    purpose: "registration",
  }));
  const refunds: ApplicationRefunds = {
    payments: [
      {
        id: id(7, 500),
        reference: "hz_test_0001",
        method: "paystack",
        status: "confirmed",
        amountMinor: 150_000,
        currency: "KES",
        receivedAt: at(4),
        createdAt: at(4),
        refundedMinor: 0,
        pendingRefundMinor: 0,
        remainingMinor: 150_000,
        allocatedMinor: 100_000,
        unallocatedMinor: 50_000,
        openIssues: 0,
      },
    ],
    hold: { state: "none", paymentDueAt: null },
    refunds: [],
    disputes: [],
  };
  const issues: PaymentIssue[] = [
    {
      id: id(7, 900),
      kind: "provider_reversed",
      status: "open",
      applicationId: applications[0]?.id ?? id(6, 1),
      applicationReference: applications[0]?.reference ?? "HZ-TEST-0001",
      paymentAttemptId: id(7, 1),
      paymentId: id(7, 500),
      refundId: null,
      disputeId: null,
      details: {},
      createdAt: at(5),
      resolvedAt: null,
      resolutionNote: null,
      resolutionOutcome: null,
      outcomes: ["payment_reopened", "fee_not_outstanding", "refer_to_admissions"],
    },
  ];
  const enrollments: EnrollmentListItem[] = [1, 2, 3].map((n) => ({
    id: id(8, n),
    status: n === 1 ? "pending" : "active",
    enrolledAt: at(10 + n),
    statusChangedAt: null,
    offeringId: id(5, 1),
    fullName: `Student ${n}`,
    programme: programmes[0].name,
    application: { id: id(6, n), reference: `HZ-TEST-${String(n).padStart(4, "0")}` },
    intake: { id: id(4, 1), name: "Example Intake" },
    trainingClass: n === 1 ? null : { id: id(5, 10), name: "Morning class" },
  }));
  const classOptions: ClassOption[] = [
    {
      id: id(5, 10),
      name: "Morning class",
      status: "planned",
      capacity: 12,
      startsOn: "2027-07-05",
      taken: 2,
      open: true,
    },
  ];
  const enquiries: EnquiryDetail[] = [1, 2, 3].map((n) => ({
    enquiry: {
      id: id(8, 100 + n),
      kind: n === 1 ? "partnership" : "contact",
      status: "new",
      fullName: `Enquirer ${n}`,
      email: `enquirer${n}@example.test`,
      phone: "+254700000000",
      organisation: n === 1 ? "Example Organisation" : null,
      organisationType: n === 1 ? "Company" : null,
      message: "A synthetic message.\nIt has two lines.",
      privacyNoticeVersion: "test-1",
      consentedAt: at(6),
      submittedAt: at(6 + n),
      statusChangedAt: null,
      handledByAdminId: null,
      handledBy: null,
      ...created,
    },
    allowedStatuses: ["in_progress", "closed"],
    history: [],
  }));
  const contributions: SupportDetail[] = [1, 2].map((n) => ({
    contribution: {
      id: id(8, 200 + n),
      reference: `HZS-TEST-000${n}`,
      fullName: `Supporter ${n}`,
      email: `supporter${n}@example.test`,
      amountMinor: 250_000 * n,
      currency: "KES",
      status: n === 1 ? "succeeded" : "pending",
      mode: "test",
      channel: "card",
      providerTransactionId: n === 1 ? "1000001" : null,
      providerStatus: n === 1 ? "success" : "ongoing",
      paidAt: n === 1 ? at(7) : null,
      lastCheckedAt: at(7),
      privacyNoticeVersion: "test-1",
      consentedAt: at(7),
      createdAt: at(7),
      refundedMinor: 0,
      pendingRefundMinor: 0,
      netMinor: n === 1 ? 250_000 : 0,
    },
    refunds: [],
    events: [],
    history: [
      {
        id: n,
        occurredAt: at(7),
        actorKind: "public",
        actorEmail: null,
        action: "support_contribution.started",
        data: {},
      },
    ],
  }));
  const users: AdminUser[] = [
    { name: "Test Administrator", permissions: ALL_PERMISSIONS, status: "active" as const },
    { name: "Second Administrator", permissions: ALL_PERMISSIONS.slice(6, 8), status: "active" as const },
    { name: "Paused Administrator", permissions: ALL_PERMISSIONS.slice(6, 7), status: "suspended" as const },
  ].map((u, i) => ({
    id: id(9, i + 1),
    email: `admin${i + 1}@example.test`,
    displayName: u.name,
    status: u.status,
    statusChangedAt: null,
    createdAt: at(1),
    permissions: u.permissions,
  }));
  const invitations: AdminInvitation[] = [
    {
      id: id(9, 100),
      email: "invited@example.test",
      displayName: "Invited Person",
      permissions: ["academy.applications.read"],
      status: "pending",
      expiresAt: at(30),
      createdAt: at(20),
    },
  ];
  const settings: SettingEntry[] = [
    { key: "applications.privacyNoticeVersion", value: "test-1", default: null },
    { key: "applications.paymentWindowHours", value: 48, default: 48 },
    { key: "payments.checkoutPaused", value: false, default: false },
    {
      key: "rateLimits.applicationSubmissions",
      value: { limit: 5, windowMinutes: 60 },
      default: { limit: 5, windowMinutes: 60 },
    },
    { key: "support.enabled", value: true, default: false },
    { key: "dataRetention.closedApplicationMonths", value: null, default: null },
  ];
  const audit: AuditEvent[] = Array.from({ length: 60 }, (_, i) => ({
    id: 60 - i,
    occurredAt: at(27 - Math.floor(i / 3), 8),
    actorKind: i % 3 ? "admin" : "system",
    actorAdminId: i % 3 ? ADMIN_ID : null,
    actorEmail: i % 3 ? "admin1@example.test" : null,
    action: i % 3 ? "application.under_review" : "payment.received",
    entityType: i % 3 ? "application" : "payment",
    entityId: id(6, 60 - i),
    data: i % 2 ? { from: "submitted" } : {},
  }));

  /* An application's page, made when first opened and kept, so decisions stick. */
  const detail = (applicationId: string): ApplicationDetail | undefined => {
    const row = applications.find((a) => a.id === applicationId);
    if (!row) return undefined;
    const known = details.get(applicationId);
    if (known) return known;
    const paid = row.registrationFee?.state === "paid";
    const made: ApplicationDetail = {
      application: {
        id: row.id,
        reference: row.reference,
        status: row.status,
        fullName: row.fullName,
        email: `${row.reference.toLowerCase()}@example.test`,
        phone: "+254700000001",
        personId: null,
        privacyNoticeVersion: "test-1",
        consentedAt: row.submittedAt,
        submittedAt: row.submittedAt,
        statusChangedAt: null,
        decidedAt: null,
        redactedAt: null,
      },
      offering: {
        programme: row.programme,
        intake: row.intake,
        edition: "Example Edition",
        location: "Example Centre",
      },
      registrationFee: row.registrationFee,
      offeringId: row.offeringId,
      enrollment: null,
      decisions: decisionsFor(row.status),
      balance: {
        obligations: [
          {
            id: id(7, 700),
            kind: "registration",
            currency: "KES",
            status: paid ? "settled" : "outstanding",
            amountMinor: 100_000,
            paidMinor: paid ? 100_000 : 0,
            outstandingMinor: paid ? 0 : 100_000,
          },
          {
            id: id(7, 701),
            kind: "tuition",
            currency: "KES",
            status: "outstanding",
            amountMinor: 2_500_000,
            paidMinor: 0,
            outstandingMinor: 2_500_000,
          },
        ],
        totals: {},
      },
      sharedPhone: [],
      personMatch: null,
      history: [
        {
          id: 1,
          occurredAt: row.submittedAt,
          actorKind: "public",
          actorEmail: null,
          action: "application.submitted",
          data: {},
        },
      ],
    };
    details.set(applicationId, made);
    return made;
  };

  return {
    locations,
    editions,
    programmes,
    intake,
    applications,
    detail,
    attempts,
    refunds,
    issues,
    enrollments,
    classOptions,
    enquiries,
    contributions,
    users,
    invitations,
    settings,
    audit,
  };
}

export function decisionsFor(status: ApplicationStatus): ApplicationDetail["decisions"] {
  if (status === "submitted") return ["start_review", "withdraw"];
  if (status === "under_review") return ["waitlist", "accept", "reject", "withdraw"];
  if (status === "waitlisted") return ["accept", "reject", "withdraw"];
  return [];
}

export const intakeList = (w: World): IntakeListItem[] => [
  {
    ...pick(w.intake.intake, [
      "id",
      "name",
      "slug",
      "status",
      "enrollmentOpensOn",
      "enrollmentClosesOn",
      "capacity",
      "timeZone",
    ]),
    edition: { id: w.editions[0].id, name: w.editions[0].name },
    location: { id: w.locations[0].id, name: w.locations[0].name },
  },
];

export const enquiryList = (w: World): EnquiryListItem[] =>
  w.enquiries.map(({ enquiry }) =>
    pick(enquiry, ["id", "kind", "status", "fullName", "organisation", "organisationType", "submittedAt"]),
  );

export const contributionList = (w: World): SupportListItem[] =>
  w.contributions.map(({ contribution }) =>
    pick(contribution, [
      "id",
      "reference",
      "fullName",
      "amountMinor",
      "currency",
      "status",
      "channel",
      "mode",
      "createdAt",
      "paidAt",
      "refundedMinor",
      "pendingRefundMinor",
    ]),
  );

export const supportSummary: SupportSummary = {
  mode: "test",
  totals: [
    {
      currency: "KES",
      succeeded: 1,
      grossMinor: 250_000,
      refundedMinor: 0,
      pendingRefundMinor: 0,
      netMinor: 250_000,
    },
  ],
  pending: 1,
  failed: 0,
  abandoned: 0,
  review: 0,
};

/* The dashboard summary: each part only with its permission, as the API does it. */
export function overview(w: World, can: (permission: Permission) => boolean): Overview {
  const count = (status: ApplicationStatus) => w.applications.filter((a) => a.status === status).length;
  return {
    admissions: can("academy.applications.read")
      ? {
          new: count("submitted"),
          underReview: count("under_review"),
          waitlisted: count("waitlisted"),
          accepted: count("accepted"),
          awaitingDecision: count("submitted") + count("under_review") + count("waitlisted"),
          lastSevenDays: 4,
          recent: w.applications
            .slice(0, 5)
            .map((a) => pick(a, ["id", "reference", "fullName", "status", "submittedAt", "programme"])),
        }
      : null,
    payments: can("academy.payments.manage")
      ? {
          lastThirtyDays: [{ currency: "KES", amountMinor: 3_000_000, payments: 30 }],
          inProgress: 2,
          openIssues: w.issues.filter((i) => i.status === "open").length,
          cashLastThirtyDays: [
            {
              currency: "KES",
              receivedMinor: 3_000_000,
              payments: 30,
              refundedMinor: 100_000,
              refunds: 1,
              netMinor: 2_900_000,
            },
          ],
          outstandingRegistration: [{ currency: "KES", amountMinor: 1_500_000, fees: 15 }],
        }
      : null,
    intakes: can("academy.intakes.manage")
      ? {
          published: [
            {
              id: w.intake.intake.id,
              name: w.intake.intake.name,
              opensOn: w.intake.intake.enrollmentOpensOn,
              closesOn: w.intake.intake.enrollmentClosesOn,
              applications: w.applications.length,
              capacity: 40,
              placesTaken: 9,
              window: "open",
            },
          ],
          drafts: 0,
        }
      : null,
    enrollments: can("academy.enrollments.manage")
      ? { active: 2, pending: 1, deferred: 0, awaitingEnrolment: count("accepted") }
      : null,
    enquiries: can("platform.enquiries.manage")
      ? {
          newPartnership: 1,
          newContact: 2,
          recent: enquiryList(w).map((e) =>
            pick(e, ["id", "kind", "status", "fullName", "organisation", "submittedAt"]),
          ),
        }
      : null,
  };
}

function pick<T, K extends keyof T>(from: T, keys: readonly K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((key) => [key, from[key]])) as Pick<T, K>;
}
