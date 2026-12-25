import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { IdentityProvider } from "@/auth/identity";
import { PERMISSION_CATALOGUE, PERMISSIONS } from "@/auth/permissions";
import { adminRoute, csvList, parseQuery } from "@/http/route";
import {
  listAdmins,
  permissionsSchema,
  reactivateAdmin,
  setAdminPermissions,
  statusSchema,
  suspendAdmin,
} from "@/modules/administrators/admins";
import {
  invitationSchema,
  inviteAdmin,
  listAdminInvitations,
  revokeAdminInvitation,
} from "@/modules/administrators/invitations";
import { auditQuerySchema, listAuditEvents } from "@/modules/audit/list";
import { listSettings, updateSetting } from "@/modules/settings/settings";
import { SETTINGS, type SettingKey } from "@/modules/settings/catalogue";
import { getOverview } from "@/modules/overview/overview";
import { getEnquiry, listEnquiries, setEnquiryStatus } from "@/modules/enquiries/admin";
import { AppError } from "@/shared/errors";

/*
 * Shared administration, used by every Huzali business: /v1/admin.
 * Administrators, invitations, the permission catalogue, operational
 * settings and the audit log.
 */

const isoTimestamp = z.iso.datetime({ offset: true });
const adminListItemResponse = z.strictObject({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  status: z.enum(["active", "suspended"]),
  statusChangedAt: isoTimestamp.nullable(),
  createdAt: isoTimestamp,
  permissions: z.array(z.enum(PERMISSIONS)),
});
const adminInvitationResponse = z.strictObject({
  id: z.uuid(),
  email: z.string(),
  displayName: z.string(),
  permissions: z.array(z.string()),
  status: z.enum(["pending", "accepted", "revoked", "expired"]),
  expiresAt: isoTimestamp,
  createdAt: isoTimestamp,
});

export function adminPlatformRoutes(
  app: FastifyInstance,
  deps: { identity: IdentityProvider | null },
) {
  const identity = () => {
    if (!deps.identity)
      throw new AppError("unavailable", "Administrator sign-in is not configured.");
    return { identity: deps.identity };
  };
  const omit = <S extends z.ZodObject>(schema: S, key: string) =>
    schema.omit({ [key]: true } as never);
  const T = {
    session: ["Admin · Session"],
    users: ["Admin · Administrators"],
    permissions: ["Admin · Permissions"],
    settings: ["Admin · Settings"],
    audit: ["Admin · Audit"],
    enquiries: ["Admin · Enquiries"],
  };

  adminRoute(app, {
    method: "GET",
    url: "/me",
    tags: T.session,
    permission: null,
    summary: "The signed-in administrator",
    description:
      "Identity and permissions, for the admin frontend to decide what to show. The API enforces permissions on every request regardless.",
    response: z.object({
      adminUserId: z.uuid(),
      email: z.string(),
      displayName: z.string(),
      permissions: z.array(z.enum(PERMISSIONS)),
    }),
    handler: async ({ ctx }) => ({
      adminUserId: ctx.actor!.adminUserId,
      email: ctx.actor!.email,
      displayName: ctx.actor!.displayName,
      permissions: [...ctx.actor!.permissions].sort(),
    }),
  });

  const applicationStatusEnum = z.enum([
    "submitted",
    "under_review",
    "waitlisted",
    "accepted",
    "rejected",
    "withdrawn",
    "lapsed",
  ]);
  adminRoute(app, {
    method: "GET",
    url: "/overview",
    tags: T.session,
    permission: null,
    summary: "Dashboard summary",
    description:
      "Admissions, payments, intakes, enrolments and website enquiries at a glance. Each part is null unless the administrator holds the permission that guards it (`academy.applications.read`, `academy.payments.manage`, `academy.intakes.manage`, `academy.enrollments.manage`, `platform.enquiries.manage`).",
    response: z.object({
      admissions: z
        .object({
          new: z.int(),
          underReview: z.int(),
          waitlisted: z.int(),
          accepted: z.int(),
          awaitingDecision: z.int(),
          lastSevenDays: z.int(),
          recent: z.array(
            z.object({
              id: z.uuid(),
              reference: z.string(),
              fullName: z.string().nullable(),
              status: applicationStatusEnum,
              submittedAt: z.iso.datetime({ offset: true }),
              programme: z.string(),
            }),
          ),
        })
        .nullable(),
      payments: z
        .object({
          lastThirtyDays: z.array(
            z.object({ currency: z.string(), amountMinor: z.int(), payments: z.int() }),
          ),
          inProgress: z.int(),
          openIssues: z.int(),
          cashLastThirtyDays: z
            .array(
              z.object({
                currency: z.string(),
                receivedMinor: z.int(),
                payments: z.int(),
                refundedMinor: z.int(),
                refunds: z.int(),
                netMinor: z.int(),
              }),
            )
            .describe(
              "Last 30 days per currency: payments received (confirmed or later refunded), refunds the provider processed, and received less refunded. Currencies are never combined.",
            ),
          outstandingRegistration: z
            .array(z.object({ currency: z.string(), amountMinor: z.int(), fees: z.int() }))
            .describe(
              "Registration fees still owed per currency: outstanding fees less their live allocations.",
            ),
        })
        .nullable(),
      intakes: z
        .object({
          published: z.array(
            z.object({
              id: z.uuid(),
              name: z.string(),
              opensOn: z.iso.date().nullable(),
              closesOn: z.iso.date().nullable(),
              applications: z.int(),
              capacity: z.int().nullable().describe("Places in the intake; null means no limit."),
              placesTaken: z
                .int()
                .describe("Pending and active enrolments, as enrolment counts them."),
              window: z.enum(["open", "not_yet_open", "ended", "no_dates"]),
            }),
          ),
          drafts: z.int(),
        })
        .nullable(),
      enrollments: z
        .object({
          active: z.int(),
          pending: z.int(),
          deferred: z.int(),
          awaitingEnrolment: z.int(),
        })
        .nullable(),
      enquiries: z
        .object({
          newPartnership: z.int(),
          newContact: z.int(),
          recent: z.array(
            z.object({
              id: z.uuid(),
              kind: z.enum(["partnership", "contact"]),
              status: z.enum(["new", "in_progress", "closed"]),
              fullName: z.string(),
              organisation: z.string().nullable(),
              submittedAt: z.iso.datetime({ offset: true }),
            }),
          ),
        })
        .nullable(),
    }),
    handler: ({ ctx }) => getOverview(ctx),
  });

  // Enquiries from the website
  const enquiryKindEnum = z.enum(["partnership", "contact"]);
  const enquiryStatusEnum = z.enum(["new", "in_progress", "closed"]);
  const enquiryQuery = z.object({
    kind: enquiryKindEnum.optional(),
    search: z.string().max(100).optional(),
    status: csvList,
    limit: z.coerce.number().int().optional(),
    offset: z.coerce.number().int().optional(),
  });
  const timestamp = z.iso.datetime({ offset: true });
  adminRoute(app, {
    method: "GET",
    url: "/enquiries",
    tags: T.enquiries,
    permission: "platform.enquiries.manage",
    summary: "List website enquiries, newest first",
    description:
      "Partnership requests and contact messages. Filter by `kind`, `status` (comma-separated or repeated) and `search` (name, email or organisation).",
    query: enquiryQuery,
    response: z.array(
      z.object({
        id: z.uuid(),
        kind: enquiryKindEnum,
        status: enquiryStatusEnum,
        fullName: z.string(),
        organisation: z.string().nullable(),
        organisationType: z.string().nullable(),
        submittedAt: timestamp,
      }),
    ),
    handler: ({ ctx, query }) =>
      listEnquiries(
        ctx,
        Object.fromEntries(
          Object.entries(parseQuery(enquiryQuery, query)).filter(([, v]) => v !== undefined),
        ),
      ),
  });
  adminRoute(app, {
    method: "GET",
    url: "/enquiries/:enquiryId",
    uuidParams: ["enquiryId"],
    tags: T.enquiries,
    permission: "platform.enquiries.manage",
    summary: "Get an enquiry with the sender's details",
    description: "Each view of personal details is recorded in the audit log.",
    response: z.object({
      enquiry: z.object({
        id: z.uuid(),
        kind: enquiryKindEnum,
        status: enquiryStatusEnum,
        fullName: z.string(),
        email: z.string(),
        phone: z.string().nullable(),
        organisation: z.string().nullable(),
        organisationType: z.string().nullable(),
        message: z.string(),
        privacyNoticeVersion: z.string(),
        consentedAt: timestamp,
        submittedAt: timestamp,
        statusChangedAt: timestamp.nullable(),
        handledByAdminId: z.uuid().nullable(),
        handledBy: z.string().nullable(),
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
      allowedStatuses: z.array(enquiryStatusEnum),
      history: z.array(
        z.object({
          id: z.int(),
          occurredAt: timestamp,
          actorEmail: z.string().nullable(),
          action: z.string(),
          data: z.record(z.string(), z.unknown()),
        }),
      ),
    }),
    handler: ({ ctx, params }) => getEnquiry(ctx, params.enquiryId),
  });
  adminRoute(app, {
    method: "POST",
    url: "/enquiries/:enquiryId/status",
    uuidParams: ["enquiryId"],
    tags: T.enquiries,
    permission: "platform.enquiries.manage",
    summary: "Change an enquiry's status",
    description:
      "New → in progress → closed (a closed enquiry can be reopened). The note is kept in the audit log.",
    body: z.object({ status: enquiryStatusEnum, note: z.string().max(2000).nullish() }),
    response: z.object({ id: z.uuid(), status: enquiryStatusEnum }),
    handler: ({ ctx, params, body }) =>
      setEnquiryStatus(ctx, { ...(body as object), enquiryId: params.enquiryId }),
  });

  adminRoute(app, {
    method: "GET",
    url: "/users",
    tags: T.users,
    summary: "List administrators with their permissions",
    response: z.array(adminListItemResponse),
    permission: "platform.users.manage",
    handler: ({ ctx }) => listAdmins(ctx),
  });
  adminRoute(app, {
    method: "PUT",
    url: "/users/:adminUserId/permissions",
    uuidParams: ["adminUserId"],
    tags: T.users,
    summary: "Replace an administrator's permissions",
    description: "Refused if it would leave no active administrator able to manage administrators.",
    permission: "platform.users.manage",
    body: omit(permissionsSchema, "adminUserId"),
    handler: ({ ctx, params, body }) =>
      setAdminPermissions(ctx, { ...(body as object), adminUserId: params.adminUserId }),
  });
  adminRoute(app, {
    method: "POST",
    url: "/users/:adminUserId/suspension",
    uuidParams: ["adminUserId"],
    tags: T.users,
    status: 204,
    summary: "Suspend an administrator",
    description:
      "Takes effect on their next request. You cannot suspend yourself or the last administrator able to manage administrators.",
    permission: "platform.users.manage",
    body: omit(statusSchema, "adminUserId"),
    handler: ({ ctx, params, body }) =>
      suspendAdmin(ctx, { ...(body as object), adminUserId: params.adminUserId }),
  });
  adminRoute(app, {
    method: "POST",
    url: "/users/:adminUserId/reactivation",
    uuidParams: ["adminUserId"],
    tags: T.users,
    status: 204,
    summary: "Reactivate a suspended administrator",
    permission: "platform.users.manage",
    body: omit(statusSchema, "adminUserId"),
    handler: ({ ctx, params, body }) =>
      reactivateAdmin(ctx, { ...(body as object), adminUserId: params.adminUserId }),
  });

  adminRoute(app, {
    method: "GET",
    url: "/invitations",
    tags: T.users,
    summary: "List administrator invitations",
    response: z.array(adminInvitationResponse),
    permission: "platform.users.manage",
    handler: ({ ctx }) => listAdminInvitations(ctx),
  });
  adminRoute(app, {
    method: "POST",
    url: "/invitations",
    tags: T.users,
    status: 201,
    summary: "Invite an administrator",
    description:
      "Records the invitation and its permissions, then asks Clerk to email a sign-up link to the admin frontend. Expiry comes from the `admins.invitationExpiryDays` setting.",
    permission: "platform.users.manage",
    body: invitationSchema,
    handler: ({ ctx, body }) => inviteAdmin(ctx, body, identity()),
  });
  adminRoute(app, {
    method: "DELETE",
    url: "/invitations/:invitationId",
    uuidParams: ["invitationId"],
    tags: T.users,
    status: 204,
    summary: "Revoke a pending invitation",
    permission: "platform.users.manage",
    handler: ({ ctx, params }) => revokeAdminInvitation(ctx, params.invitationId, identity()),
  });

  adminRoute(app, {
    method: "GET",
    url: "/permissions",
    tags: T.permissions,
    permission: null,
    summary: "The permission catalogue",
    description:
      "Every permission with its namespace and what it allows, for the administrator management screens.",
    response: z.array(
      z.object({ key: z.enum(PERMISSIONS), namespace: z.string(), description: z.string() }),
    ),
    handler: async () =>
      PERMISSIONS.map((key) => ({
        key,
        namespace: key.split(".")[0],
        description: PERMISSION_CATALOGUE[key],
      })),
  });

  adminRoute(app, {
    method: "GET",
    url: "/settings",
    tags: T.settings,
    summary: "Operational settings with current values and defaults",
    permission: "platform.settings.manage",
    response: z.array(
      z.strictObject({
        key: z.enum(Object.keys(SETTINGS) as [SettingKey, ...SettingKey[]]),
        value: z.unknown(),
        default: z.unknown(),
      }),
    ),
    handler: ({ ctx }) => listSettings(ctx),
  });
  adminRoute(app, {
    method: "PUT",
    url: "/settings/:key",
    tags: T.settings,
    summary: "Change an operational setting",
    description:
      "The value is validated against the setting's own rules. The change is audited with its previous value.",
    permission: "platform.settings.manage",
    body: z.object({ value: z.unknown() }),
    handler: ({ ctx, params, body }) =>
      updateSetting(ctx, params.key, (body as { value?: unknown } | null)?.value),
  });

  adminRoute(app, {
    method: "GET",
    url: "/audit",
    tags: T.audit,
    summary: "Audit events, newest first",
    description: "Keyset pagination: pass the returned `nextCursor` as `cursor`.",
    permission: "platform.audit.read",
    query: auditQuerySchema.partial(),
    response: z.strictObject({
      events: z.array(
        z.strictObject({
          id: z.int(),
          occurredAt: z.iso.datetime({ offset: true }),
          actorKind: z.enum(["admin", "public", "system"]),
          actorAdminId: z.uuid().nullable(),
          actorEmail: z.string().nullable(),
          action: z.string(),
          entityType: z.string(),
          entityId: z.uuid().nullable(),
          data: z.record(z.string(), z.unknown()),
        }),
      ),
      nextCursor: z.int().nullable(),
    }),
    handler: ({ ctx, query }) => listAuditEvents(ctx, query),
  });
}
