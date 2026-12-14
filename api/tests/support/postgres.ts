import { randomBytes } from "node:crypto";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";

import * as schema from "@/database/schema";
import type { Database } from "@/database/types";

/* The real PostgreSQL server for tests/postgres, if configured. */
export const testDatabaseUrl = process.env.TEST_DATABASE_URL;

/*
 * A temporary database on the TEST_DATABASE_URL server with every migration
 * applied. The database named in the URL is only used to issue CREATE and
 * DROP DATABASE; its data is never read or changed. drop() removes the
 * temporary database. The role needs CREATEDB.
 */
/*
 * Refuses a TEST_DATABASE_URL naming an operational database, so a
 * mis-set variable can never point the tests at application data. (They
 * would not touch it anyway: only the random huzali_test_* database is
 * written, and only it is dropped.)
 */
export function assertSafeTestServer(url: string, operationalUrls: (string | undefined)[]) {
  const target = new URL(url);
  const named = target.pathname.slice(1);
  if (/^huzali_(academy|beauty|platform)/.test(named) || named.startsWith("huzali_test_")) {
    throw new Error(
      `TEST_DATABASE_URL must name a maintenance database (e.g. neondb), not "${named}".`,
    );
  }
  for (const other of operationalUrls) {
    if (!other) continue;
    const o = new URL(other);
    if (o.hostname === target.hostname && o.pathname === target.pathname) {
      throw new Error("TEST_DATABASE_URL must not be the operational database.");
    }
  }
}

export async function createTemporaryDatabase(poolSize = 12) {
  if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is not set.");
  assertSafeTestServer(testDatabaseUrl, [
    process.env.DATABASE_URL,
    process.env.DATABASE_URL_UNPOOLED,
  ]);
  const name = `huzali_test_${randomBytes(6).toString("hex")}`;
  const admin = new Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(testDatabaseUrl);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString(), max: poolSize });
  pool.on("error", () => {}); // idle clients closed by DROP DATABASE at the end
  const db = drizzle(pool, { schema }) as unknown as Database;
  await migrate(drizzle(pool), { migrationsFolder: "drizzle" });
  return {
    name,
    db,
    pool,
    async drop() {
      await pool.end().catch(() => {});
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
