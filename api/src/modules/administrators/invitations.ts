import { and, count, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { email, id, name, parseInput } from "@/shared/validation";
import { recordAudit } from "@/modules/audit/record";
import type { Actor } from "@/auth/actor";
import type { IdentityProvider, IdentityUser } from "@/auth/identity";
import { isPermission, PERMISSIONS } from "@/auth/permissions";
import { adminInvitations, adminPermissions, adminUsers } from "@/database/schema";
import type { Database } from "@/database/types";
import {
  AppError,
  conflict,
  invalidTransition,
  isAppError,
  notFound,
  translateDbErrors,
} from "@/shared/errors";
import { getSetting } from "@/modules/settings/settings";

/*
 * Invitation-only administrator onboarding. An invitation is stored here
 * first (the record of who may become an administrator, with what
 * permissions), then Clerk emails the sign-up link. Clerk's own sign-up must
 * be set to Restricted so nobody can register without an invitation.
 */

export const invitationSchema = z.strictObject({
  email,
  displayName: name,
  permissions: z
    .array(z.enum(PERMISSIONS))
    .min(1)
    .transform((list) => [...new Set(list)].sort()),
});

export type InvitationDeps = { identity: IdentityProvider; now?: Date };

const DAY_MS = 86_400_000;

async function sendInvitation(
  db: Database,
  invitation: { id: string; email: string },
  expiresInDays: number,
  identity: IdentityProvider,
  actor: Actor | "system",
) {
  let providerId: string;
  try {
    providerId = await identity.createInvitation({
      email: invitation.email,
      adminInvitationId: invitation.id,
      expiresInDays,
    });
  } catch {
    // The email could not be sent: withdraw the invitation so it cannot be
    // used half-made. The administrator can simply invite again.
    await db.transaction(async (tx) => {
      await tx
        .update(adminInvitations)
        .set({ status: "revoked", revokedAt: new Date() })
        .where(eq(adminInvitations.id, invitation.id));
      await recordAudit(tx, actor, {
        action: "admin_invitation.send_failed",
        entityType: "admin_invitation",
        entityId: invitation.id,
      });
    });
    throw new AppError("unavailable", "The invitation email could not be sent. Try again shortly.");
  }
  await db
    .update(adminInvitations)
    .set({ clerkInvitationId: providerId })
    .where(eq(adminInvitations.id, invitation.id));
}

async function insertInvitation(
  tx: Database,
  values: z.output<typeof invitationSchema>,
  actor: Actor | "system",
  now: Date,
  expiresInDays: number,
) {
  const [existingAdmin] = await tx
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(sql`lower(${adminUsers.email}) = ${values.email}`);
  if (existingAdmin) {
    throw conflict("This email already belongs to an administrator; change their access instead.");
  }
  // A stale pending invitation for the same email gives way to the new one.
  await tx
    .update(adminInvitations)
    .set({ status: "revoked", revokedAt: now })
    .where(
      and(
        sql`lower(${adminInvitations.email}) = ${values.email}`,
        eq(adminInvitations.status, "pending"),
        sql`${adminInvitations.expiresAt} <= ${now.toISOString()}`,
      ),
    );
  const [invitation] = await tx
    .insert(adminInvitations)
    .values({
      email: values.email,
      displayName: values.displayName,
      permissions: values.permissions,
      expiresAt: new Date(now.getTime() + expiresInDays * DAY_MS),
      invitedByAdminId: typeof actor === "string" ? null : actor.adminUserId,
    })
    .returning();
  await recordAudit(tx, actor, {
    action: "admin_invitation.created",
    entityType: "admin_invitation",
    entityId: invitation.id,
    data: { permissions: values.permissions, expiresInDays },
  });
  return invitation;
}

/* Invites an administrator. Requires platform.users.manage. */
export async function inviteAdmin(
  ctx: AdminContext,
  input: unknown,
  { identity, now = new Date() }: InvitationDeps,
) {
  const values = parseInput(invitationSchema, input);
  const expiresInDays = await getSetting(ctx.db, "admins.invitationExpiryDays");
  const invitation = await adminTransaction(ctx, "platform.users.manage", (tx, actor) =>
    insertInvitation(tx, values, actor, now, expiresInDays),
  );
  await sendInvitation(ctx.db, invitation, expiresInDays, identity, ctx.actor!);
  return { id: invitation.id, expiresAt: invitation.expiresAt };
}

/*
 * Invites the first administrator, with every permission. Run once from the
 * command line by someone with database access; refused as soon as any
 * administrator or pending invitation exists.
 */
export async function inviteFirstAdmin(
  db: Database,
  input: { email: string; displayName: string },
  { identity, now = new Date() }: InvitationDeps,
) {
  const values = parseInput(invitationSchema, {
    ...input,
    permissions: [...PERMISSIONS],
  });
  const expiresInDays = await getSetting(db, "admins.invitationExpiryDays");
  const invitation = await translateDbErrors(() =>
    db.transaction(async (tx) => {
      // Serialise concurrent bootstrap attempts.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('huzali.admin_management'))`);
      const [{ admins }] = await tx.select({ admins: count() }).from(adminUsers);
      const [{ pending }] = await tx
        .select({ pending: count() })
        .from(adminInvitations)
        .where(and(eq(adminInvitations.status, "pending"), gt(adminInvitations.expiresAt, now)));
      if (admins > 0 || pending > 0) {
        throw conflict(
          "An administrator already exists or has been invited; invite others from the dashboard.",
        );
      }
      return insertInvitation(tx, values, "system", now, expiresInDays);
    }),
  );
  await sendInvitation(db, invitation, expiresInDays, identity, "system");
  return { id: invitation.id, expiresAt: invitation.expiresAt };
}

/* Withdraws a pending invitation. Requires platform.users.manage. */
export async function revokeAdminInvitation(
  ctx: AdminContext,
  invitationId: unknown,
  { identity, now = new Date() }: InvitationDeps,
) {
  const invitationKey = parseInput(id, invitationId);
  const revoked = await adminTransaction(ctx, "platform.users.manage", async (tx, actor) => {
    const [invitation] = await tx
      .select()
      .from(adminInvitations)
      .where(eq(adminInvitations.id, invitationKey))
      .for("update");
    if (!invitation) throw notFound("Invitation");
    if (invitation.status !== "pending") {
      throw invalidTransition("Invitation", invitation.status, "revoked");
    }
    await tx
      .update(adminInvitations)
      .set({ status: "revoked", revokedAt: now })
      .where(eq(adminInvitations.id, invitation.id));
    await recordAudit(tx, actor, {
      action: "admin_invitation.revoked",
      entityType: "admin_invitation",
      entityId: invitation.id,
    });
    return invitation;
  });
  // Our record is authoritative: a revoked invitation can never be accepted,
  // even if withdrawing Clerk's copy fails.
  if (revoked.clerkInvitationId) {
    await identity.revokeInvitation(revoked.clerkInvitationId).catch(() => {});
  }
}

export async function listAdminInvitations(ctx: AdminContext, now = new Date()) {
  return adminRead(ctx, "platform.users.manage", async (db) => {
    const rows = await db
      .select({
        id: adminInvitations.id,
        email: adminInvitations.email,
        displayName: adminInvitations.displayName,
        permissions: adminInvitations.permissions,
        status: adminInvitations.status,
        expiresAt: adminInvitations.expiresAt,
        createdAt: adminInvitations.createdAt,
      })
      .from(adminInvitations)
      .orderBy(sql`${adminInvitations.createdAt} DESC`);
    return rows.map((row) => ({
      ...row,
      status: row.status === "pending" && row.expiresAt <= now ? ("expired" as const) : row.status,
    }));
  });
}

/*
 * Accepts the invitation matching a signed-in Clerk user, creating their
 * administrator record. The invitation must be pending and unexpired, and
 * addressed to an email the user has verified; if the user signed up
 * through a Clerk invitation we sent, it must be that very invitation.
 * Returns the new administrator's id, or null when there is nothing to accept.
 */
export async function acceptAdminInvitation(
  db: Database,
  user: IdentityUser,
  now = new Date(),
): Promise<string | null> {
  if (user.verifiedEmails.length === 0) return null;
  try {
    return await translateDbErrors(() =>
      db.transaction(async (tx) => {
        const emails = user.verifiedEmails.map((e) => e.toLowerCase());
        const [invitation] = await tx
          .select()
          .from(adminInvitations)
          .where(
            and(
              eq(adminInvitations.status, "pending"),
              gt(adminInvitations.expiresAt, now),
              sql`lower(${adminInvitations.email}) IN (${sql.join(
                emails.map((e) => sql`${e}`),
                sql`, `,
              )})`,
              user.adminInvitationId ? eq(adminInvitations.id, user.adminInvitationId) : undefined,
            ),
          )
          .limit(1)
          .for("update");
        if (!invitation) return null;

        const [admin] = await tx
          .insert(adminUsers)
          .values({
            clerkUserId: user.id,
            email: invitation.email,
            displayName: invitation.displayName,
            statusChangedAt: now,
          })
          .returning();
        const granted = invitation.permissions.filter(isPermission);
        if (granted.length) {
          await tx.insert(adminPermissions).values(
            granted.map((permission) => ({
              adminUserId: admin.id,
              permission,
            })),
          );
        }
        await tx
          .update(adminInvitations)
          .set({
            status: "accepted",
            acceptedAdminId: admin.id,
            acceptedAt: now,
          })
          .where(eq(adminInvitations.id, invitation.id));
        await recordAudit(
          tx,
          {
            adminUserId: admin.id,
            email: admin.email,
            displayName: admin.displayName,
            permissions: new Set(),
          },
          {
            action: "admin_invitation.accepted",
            entityType: "admin_invitation",
            entityId: invitation.id,
            data: { adminUserId: admin.id, permissions: granted },
          },
        );
        return admin.id;
      }),
    );
  } catch (error) {
    // A concurrent request linked this user first: use that record.
    if (isAppError(error, "conflict")) {
      const [linked] = await db
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(eq(adminUsers.clerkUserId, user.id));
      return linked?.id ?? null;
    }
    throw error;
  }
}
