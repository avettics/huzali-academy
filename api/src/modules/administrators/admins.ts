import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { id, optionalText, parseInput } from "@/shared/validation";
import { recordAudit } from "@/modules/audit/record";
import { isPermission, PERMISSIONS } from "@/auth/permissions";
import { adminPermissions, adminUsers } from "@/database/schema";
import type { Database } from "@/database/types";
import type { Actor } from "@/auth/actor";
import { AppError, conflict, invalidTransition, notFound } from "@/shared/errors";

/*
 * Administrator management: permissions, suspension and reactivation.
 * Changes are serialised with an advisory lock, and none may leave the
 * Academy without an active administrator who can manage administrators.
 */

/*
 * Serialises administrator changes, then re-checks the acting administrator
 * under that lock: two administrators suspending each other at once cannot
 * both succeed.
 */
async function lockAdminManagement(tx: Database, actor: Actor) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('huzali.admin_management'))`);
  const [self] = await tx
    .select({ status: adminUsers.status })
    .from(adminUsers)
    .where(eq(adminUsers.id, actor.adminUserId));
  if (self?.status !== "active") {
    throw new AppError("forbidden", "Your administrator account is not active.");
  }
}

async function loadAdminForUpdate(tx: Database, adminUserId: string) {
  const [admin] = await tx
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.id, adminUserId))
    .for("update");
  if (!admin) throw notFound("Administrator");
  return admin;
}

/* Other active administrators who can manage administrators. */
async function otherManagers(tx: Database, exceptAdminId: string) {
  const rows = await tx
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .innerJoin(adminPermissions, eq(adminPermissions.adminUserId, adminUsers.id))
    .where(
      and(
        eq(adminUsers.status, "active"),
        eq(adminPermissions.permission, "platform.users.manage"),
        ne(adminUsers.id, exceptAdminId),
      ),
    );
  return rows.length;
}

export async function listAdmins(ctx: AdminContext) {
  return adminRead(ctx, "platform.users.manage", async (db) => {
    const admins = await db
      .select({
        id: adminUsers.id,
        email: adminUsers.email,
        displayName: adminUsers.displayName,
        status: adminUsers.status,
        statusChangedAt: adminUsers.statusChangedAt,
        createdAt: adminUsers.createdAt,
      })
      .from(adminUsers)
      .orderBy(adminUsers.displayName);
    const grants = await db.select().from(adminPermissions);
    return admins.map((admin) => ({
      ...admin,
      permissions: grants
        .filter((g) => g.adminUserId === admin.id)
        .map((g) => g.permission)
        .filter(isPermission)
        .sort(),
    }));
  });
}

export const permissionsSchema = z.strictObject({
  adminUserId: id,
  permissions: z.array(z.enum(PERMISSIONS)).transform((list) => [...new Set(list)].sort()),
});

/* Replaces an administrator's permissions. Requires platform.users.manage. */
export async function setAdminPermissions(ctx: AdminContext, input: unknown) {
  const values = parseInput(permissionsSchema, input);
  return adminTransaction(ctx, "platform.users.manage", async (tx, actor) => {
    await lockAdminManagement(tx, actor);
    const admin = await loadAdminForUpdate(tx, values.adminUserId);
    const current = (
      await tx
        .select({ permission: adminPermissions.permission })
        .from(adminPermissions)
        .where(eq(adminPermissions.adminUserId, admin.id))
    ).map((g) => g.permission);

    const losesManage =
      current.includes("platform.users.manage") &&
      !values.permissions.includes("platform.users.manage");
    if (losesManage && admin.status === "active" && (await otherManagers(tx, admin.id)) === 0) {
      throw conflict(
        "At least one active administrator must keep the permission to manage administrators.",
      );
    }

    await tx.delete(adminPermissions).where(eq(adminPermissions.adminUserId, admin.id));
    if (values.permissions.length) {
      await tx.insert(adminPermissions).values(
        values.permissions.map((permission) => ({
          adminUserId: admin.id,
          permission,
        })),
      );
    }
    await recordAudit(tx, actor, {
      action: "admin.permissions_changed",
      entityType: "admin_user",
      entityId: admin.id,
      data: {
        granted: values.permissions.filter((p) => !current.includes(p)),
        revoked: current.filter((p) => !(values.permissions as string[]).includes(p)),
      },
    });
    return values.permissions;
  });
}

export const statusSchema = z.strictObject({
  adminUserId: id,
  /* Why, for the audit log. Never personal data. */
  reason: optionalText,
});

/*
 * Suspends an administrator. Access ends on their next request, whatever the
 * state of their Clerk session, because every request re-checks this status.
 */
export async function suspendAdmin(ctx: AdminContext, input: unknown) {
  const values = parseInput(statusSchema, input);
  return adminTransaction(ctx, "platform.users.manage", async (tx, actor) => {
    await lockAdminManagement(tx, actor);
    if (values.adminUserId === actor.adminUserId) {
      throw conflict("You cannot suspend your own account.");
    }
    const admin = await loadAdminForUpdate(tx, values.adminUserId);
    if (admin.status !== "active") {
      throw invalidTransition("Administrator", admin.status, "suspended");
    }
    if ((await otherManagers(tx, admin.id)) === 0) {
      throw conflict(
        "At least one active administrator must keep the permission to manage administrators.",
      );
    }
    await tx
      .update(adminUsers)
      .set({ status: "suspended", statusChangedAt: new Date() })
      .where(eq(adminUsers.id, admin.id));
    await recordAudit(tx, actor, {
      action: "admin.suspended",
      entityType: "admin_user",
      entityId: admin.id,
      data: { reason: values.reason },
    });
  });
}

export async function reactivateAdmin(ctx: AdminContext, input: unknown) {
  const values = parseInput(statusSchema, input);
  return adminTransaction(ctx, "platform.users.manage", async (tx, actor) => {
    await lockAdminManagement(tx, actor);
    const admin = await loadAdminForUpdate(tx, values.adminUserId);
    if (admin.status !== "suspended") {
      throw invalidTransition("Administrator", admin.status, "active");
    }
    await tx
      .update(adminUsers)
      .set({ status: "active", statusChangedAt: new Date() })
      .where(eq(adminUsers.id, admin.id));
    await recordAudit(tx, actor, {
      action: "admin.reactivated",
      entityType: "admin_user",
      entityId: admin.id,
      data: { reason: values.reason },
    });
  });
}

/*
 * Operator command (scripts/grant-permission.ts), for a permission added to
 * the catalogue after administrators were set up: grants it to every active
 * administrator who manages administrators (and so could grant it to
 * themselves), recorded in the audit log as a system action. Returns the
 * administrators newly granted; running it again grants nothing twice.
 */
export async function grantToAdministratorManagers(db: Database, permission: string) {
  if (!isPermission(permission))
    throw new AppError("validation_failed", `Unknown permission "${permission}".`);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('huzali.admin_management'))`);
    const managers = await tx
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .innerJoin(adminPermissions, eq(adminPermissions.adminUserId, adminUsers.id))
      .where(
        and(
          eq(adminUsers.status, "active"),
          eq(adminPermissions.permission, "platform.users.manage"),
        ),
      );
    if (managers.length === 0) return [];
    const granted = await tx
      .insert(adminPermissions)
      .values(managers.map((m) => ({ adminUserId: m.id, permission })))
      .onConflictDoNothing()
      .returning({ adminUserId: adminPermissions.adminUserId });
    const ids = granted.map((row) => row.adminUserId);
    for (const adminUserId of ids) {
      await recordAudit(tx, "system", {
        action: "admin.permissions_changed",
        entityType: "admin_user",
        entityId: adminUserId,
        data: {
          granted: [permission],
          revoked: [],
          reason: "New permission for administrators who manage administrators.",
        },
      });
    }
    return ids;
  });
}
