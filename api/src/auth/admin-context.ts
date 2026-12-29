import { and, eq } from "drizzle-orm";

import type { Actor } from "@/auth/actor";
import type { Permission } from "@/auth/permissions";
import { requirePermission } from "@/auth/require-permission";
import { adminPermissions, adminUsers } from "@/database/schema";
import type { Database } from "@/database/types";
import { AppError, translateDbErrors } from "@/shared/errors";

/*
 * What every administrative service receives: built for each request by
 * plugins/admin-auth.ts, after the session token has been verified.
 */
export type AdminContext = { db: Database; actor: Actor | null };

/*
 * Re-checks, inside the operation's own transaction, that the actor is still
 * an active administrator holding the permission, so a suspension or
 * revocation that lands while a request is in flight still stops it.
 */
async function assertStillAuthorized(db: Database, actor: Actor, permission: Permission) {
  const [row] = await db
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .innerJoin(
      adminPermissions,
      and(
        eq(adminPermissions.adminUserId, adminUsers.id),
        eq(adminPermissions.permission, permission),
      ),
    )
    .where(and(eq(adminUsers.id, actor.adminUserId), eq(adminUsers.status, "active")));
  if (!row) {
    throw new AppError("forbidden", "You do not have permission to do this.", {
      permission,
    });
  }
}

/*
 * Checks the permission, then runs `work` in one transaction, so a change and
 * its audit event are committed together or not at all.
 */
export async function adminTransaction<T>(
  ctx: AdminContext,
  permission: Permission,
  work: (tx: Database, actor: Actor) => Promise<T>,
): Promise<T> {
  const { actor } = ctx;
  requirePermission(actor, permission);
  return translateDbErrors(() =>
    ctx.db.transaction(async (tx) => {
      await assertStillAuthorized(tx, actor, permission);
      return work(tx, actor);
    }),
  );
}

/* Read-only admin access: permission check, no transaction. */
export async function adminRead<T>(
  ctx: AdminContext,
  permission: Permission,
  work: (db: Database) => Promise<T>,
): Promise<T> {
  requirePermission(ctx.actor, permission);
  await assertStillAuthorized(ctx.db, ctx.actor, permission);
  return work(ctx.db);
}
