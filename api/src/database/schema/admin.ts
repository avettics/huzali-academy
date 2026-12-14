import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { timestamps } from "@/database/schema/common";

export const adminStatus = pgEnum("admin_status", ["active", "suspended"]);
export const adminInvitationStatus = pgEnum("admin_invitation_status", [
  "pending",
  "accepted",
  "revoked",
]);
export const auditActorKind = pgEnum("audit_actor_kind", ["admin", "public", "system"]);

/*
 * Administrators. Clerk proves who someone is (sign-in, sessions); this table
 * decides whether that Clerk user is an administrator, and the status and
 * permissions here are checked on every request. Rows are created only by
 * accepting an invitation, and suspended, never deleted, so audit history
 * stays whole.
 */
export const adminUsers = pgTable(
  "admin_users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").notNull().unique(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    status: adminStatus("status").notNull().default("active"),
    statusChangedAt: timestamp("status_changed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("admin_users_email_key").on(sql`lower(${t.email})`)],
);

/* Permissions granted to an administrator; names come from the code catalogue. */
export const adminPermissions = pgTable(
  "admin_permissions",
  {
    adminUserId: uuid("admin_user_id")
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.adminUserId, t.permission] })],
);

/*
 * The only way to become an administrator. An invitation names an email
 * address and the permissions to grant; it is accepted by a Clerk user who
 * has verified that address. A pending invitation past `expiresAt` is
 * treated as expired.
 */
export const adminInvitations = pgTable(
  "admin_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    permissions: text("permissions").array().notNull(),
    status: adminInvitationStatus("status").notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /* Null only for the first administrator, invited from the command line. */
    invitedByAdminId: uuid("invited_by_admin_id").references(() => adminUsers.id, {
      onDelete: "restrict",
    }),
    clerkInvitationId: text("clerk_invitation_id").unique(),
    acceptedAdminId: uuid("accepted_admin_id").references(() => adminUsers.id, {
      onDelete: "restrict",
    }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("admin_invitations_one_pending_per_email")
      .on(sql`lower(${t.email})`)
      .where(sql`${t.status} = 'pending'`),
    check(
      "admin_invitations_accepted_has_admin",
      sql`(${t.status} = 'accepted') = (${t.acceptedAdminId} IS NOT NULL)`,
    ),
  ],
);

/*
 * Append-only record of sensitive changes; a trigger blocks updates and
 * deletes. The actor is a plain id plus email snapshot, not a foreign key, so
 * the record never changes when an administrator does. Public actions (an
 * applicant submitting an application) and system jobs have no admin.
 */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    actorKind: auditActorKind("actor_kind").notNull().default("admin"),
    actorAdminId: uuid("actor_admin_id"),
    actorEmail: text("actor_email"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    index("audit_events_entity_idx").on(t.entityType, t.entityId),
    index("audit_events_occurred_at_idx").on(t.occurredAt),
    check(
      "audit_events_admin_actor",
      sql`(${t.actorKind} = 'admin') = (${t.actorAdminId} IS NOT NULL)`,
    ),
  ],
);
