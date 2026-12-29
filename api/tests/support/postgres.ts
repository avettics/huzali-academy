import { randomBytes } from "node:crypto";

import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";

import { applyMigrations } from "@/database/apply-migrations";

import * as schema from "@/database/schema";
import type { Database } from "@/database/types";

/*
 * A test server address prepared by ./postgres-server.ts. Missing means the
 * suite was not started with `npm run test:postgres`: a failure, not a skip.
 */
export function requiredTestUrl(name: string) {
  const url = process.env[name];
  if (!url) throw new Error(`${name} is not set. Run these tests with "npm run test:postgres".`);
  return url;
}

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

/*
 * The direct (unpooled) endpoint for a Neon URL. Session advisory locks, which
 * the migration runner takes, need one session for the whole run; through
 * the transaction-mode pooler each statement may use a different session.
 */
export function directUrl(url: string) {
  const parsed = new URL(url);
  parsed.hostname = parsed.hostname.replace("-pooler", "");
  return parsed.toString();
}

export async function createTemporaryDatabase(poolSize = 12, options: { migrate?: boolean } = {}) {
  const testDatabaseUrl = requiredTestUrl("TEST_DATABASE_URL");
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
  // The same migration runner as production, one transaction per migration,
  // on a direct connection as in production.
  const direct = directUrl(url.toString());
  if (options.migrate !== false) {
    const migrator = new Client({ connectionString: direct });
    await migrator.connect();
    try {
      await applyMigrations(migrator);
    } finally {
      await migrator.end();
    }
  }
  return {
    name,
    db,
    pool,
    directUrl: direct,
    async drop() {
      await pool.end().catch(() => {});
      await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end();
    },
  };
}
