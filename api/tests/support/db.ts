import { openAsBlob } from "node:fs";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterEach, beforeEach, inject } from "vitest";

import { resolveActor, type Actor } from "@/auth/actor";
import { PERMISSIONS, type Permission } from "@/auth/permissions";
import * as schema from "@/database/schema";
import type { Database } from "@/database/types";

import { FakeIdentity } from "./identity";

/*
 * A fresh, isolated PostgreSQL database (PGlite runs the real engine in
 * process) with every migration in ./drizzle applied, started from the copy
 * this run migrated once (see ./migrated-snapshot.ts). Nothing external is
 * touched.
 */
let runningTest = false;
const perTest: PGlite[] = [];

/*
 * Databases opened for a single test are closed when it ends: each holds a
 * whole PostgreSQL in memory, and a file of forty tests would keep them all.
 * One opened in beforeAll serves its whole file and goes with its worker.
 */
beforeEach(() => {
  runningTest = true;
});
afterEach(async () => {
  runningTest = false;
  for (const client of perTest.splice(0)) if (!client.closed) await client.close();
});

export async function createTestDatabase() {
  const client = new PGlite({ loadDataDir: await openAsBlob(inject("migratedSnapshot")) });
  await client.waitReady;
  if (runningTest) perTest.push(client);
  const db = drizzle(client, { schema }) as unknown as Database;
  return { client, db };
}

let adminCount = 0;

/*
 * Creates an administrator linked to a Clerk user id and resolves them the
 * way a request does (Clerk user id -> active admin record -> permissions).
 */
export async function signInAdmin(
  db: Database,
  permissions: readonly Permission[],
  options: { status?: "active" | "suspended" } = {},
): Promise<{ actor: Actor | null; clerkUserId: string; adminUserId: string }> {
  adminCount += 1;
  const clerkUserId = `user_test_${adminCount}`;
  const [admin] = await db
    .insert(schema.adminUsers)
    .values({
      clerkUserId,
      email: `admin${adminCount}@example.test`,
      displayName: `Admin ${adminCount}`,
      status: options.status ?? "active",
    })
    .returning();
  if (permissions.length) {
    await db.insert(schema.adminPermissions).values(
      permissions.map((permission) => ({
        adminUserId: admin.id,
        permission,
      })),
    );
  }
  return {
    actor: await resolveActor(db, new FakeIdentity(), clerkUserId),
    clerkUserId,
    adminUserId: admin.id,
  };
}

export const ALL_PERMISSIONS: Permission[] = [...PERMISSIONS];
