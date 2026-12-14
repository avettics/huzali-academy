import { and, eq } from "drizzle-orm";

import { acceptAdminInvitation } from "@/modules/administrators/invitations";
import { adminPermissions, adminUsers } from "@/database/schema";
import type { Database } from "@/database/types";
import { AppError } from "@/shared/errors";

import type { IdentityProvider } from "@/auth/identity";
import { isPermission, type Permission } from "@/auth/permissions";

/*
 * A verified, active administrator for the current request. Only
 * loadActor() builds one, from the database; services never take an
 * administrator's id or permissions from user input.
 */
export type Actor = Readonly<{
  adminUserId: string;
  email: string;
  displayName: string;
  permissions: ReadonlySet<Permission>;
}>;

export async function loadActor(db: Database, adminUserId: string): Promise<Actor | null> {
  const [admin] = await db
    .select({ id: adminUsers.id, email: adminUsers.email, displayName: adminUsers.displayName })
    .from(adminUsers)
    .where(and(eq(adminUsers.id, adminUserId), eq(adminUsers.status, "active")));
  if (!admin) return null;

  const grants = await db
    .select({ permission: adminPermissions.permission })
    .from(adminPermissions)
    .where(eq(adminPermissions.adminUserId, admin.id));

  return Object.freeze({
    adminUserId: admin.id,
    email: admin.email,
    displayName: admin.displayName,
    permissions: new Set(grants.map((g) => g.permission).filter(isPermission)),
  });
}

/*
 * The administrator behind a signed-in Clerk user, or null. A Clerk account
 * alone grants nothing: the user must be linked to an active admin record,
 * or hold a valid invitation for an email address they have verified, which
 * is accepted (and linked) here.
 */
export async function resolveActor(
  db: Database,
  identity: IdentityProvider,
  clerkUserId: string | null | undefined,
  now = new Date(),
): Promise<Actor | null> {
  if (!clerkUserId) return null;
  const linkedId = () => findLinkedAdmin(db, clerkUserId);
  const linked = await linkedId();
  if (linked) return loadActor(db, linked);

  const user = await identity.getUser(clerkUserId);
  if (!user) return null;
  const adminUserId = await acceptAdminInvitation(db, user, now);
  if (adminUserId) return loadActor(db, adminUserId);
  // A first sign-in often sends parallel requests. If another one accepted
  // the invitation while this one waited on its row lock, the user is now
  // linked: use that record instead of refusing a genuine administrator.
  const linkedMeanwhile = await linkedId();
  return linkedMeanwhile ? loadActor(db, linkedMeanwhile) : null;
}

async function findLinkedAdmin(db: Database, clerkUserId: string): Promise<string | null> {
  const [linked] = await db
    .select({ id: adminUsers.id })
    .from(adminUsers)
    .where(eq(adminUsers.clerkUserId, clerkUserId));
  return linked?.id ?? null;
}

/* Throws unless there is an actor holding `permission`. */
export function requirePermission(
  actor: Actor | null | undefined,
  permission: Permission,
): asserts actor is Actor {
  if (!actor) throw new AppError("unauthenticated", "Sign in as an administrator.");
  if (!actor.permissions.has(permission)) {
    throw new AppError("forbidden", "You do not have permission to do this.", {
      permission,
    });
  }
}
