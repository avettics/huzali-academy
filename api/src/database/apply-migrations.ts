import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";

/*
 * Applies pending migrations, one transaction each, with the same
 * bookkeeping as drizzle's migrator (drizzle.__drizzle_migrations: the
 * file's sha256 and the journal's timestamp), so the two are
 * interchangeable on any database.
 *
 * Two differences from drizzle's own migrator:
 *   - The "drizzle" schema and its table are created only when missing.
 *     drizzle always runs CREATE SCHEMA IF NOT EXISTS, which PostgreSQL
 *     checks against CREATE on the DATABASE even when the schema exists, so
 *     the least-privilege migration role (which owns the schemas but has no
 *     database-level CREATE) could never apply a migration with it.
 *   - Each migration commits on its own. PostgreSQL refuses to use an enum
 *     value in the transaction that added it, so a later migration may
 *     depend on an earlier one being committed (drizzle applies all pending
 *     migrations in one transaction).
 */
export type SqlClient = {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  /* Runs SQL that may hold several statements (PGlite; pg's query does this already). */
  exec?(text: string): Promise<unknown>;
};

export function migrationFiles(folder = "drizzle", upTo?: number): MigrationMeta[] {
  const all = readMigrationFiles({ migrationsFolder: folder });
  return upTo === undefined ? all : all.slice(0, upTo + 1);
}

/* Held for the whole run, so two runs (two deploys, two people) queue instead of racing. */
export const MIGRATION_LOCK_KEY = 4812031508;

export class MigrationHistoryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationHistoryError";
  }
}

/*
 * Checks the recorded history against the files before anything runs:
 * every applied migration must be a known file, unedited (same hash), and
 * the applied ones must be exactly the oldest files (no gaps), so a
 * pending migration is always newer than everything applied.
 */
function checkHistory(
  migrations: MigrationMeta[],
  applied: { hash: string; created_at: string | number }[],
) {
  for (const row of applied) {
    const file = migrations.find((m) => m.folderMillis === Number(row.created_at));
    if (!file) {
      throw new MigrationHistoryError(
        `An applied migration (${row.created_at}) matches no local file. Stop and investigate.`,
      );
    }
    if (file.hash !== row.hash) {
      throw new MigrationHistoryError(
        `The applied migration ${row.created_at} differs from its local file (edited after it was applied).`,
      );
    }
  }
  const done = new Set(applied.map((r) => Number(r.created_at)));
  const last = Math.max(-Infinity, ...done);
  const gaps = migrations.filter((m) => m.folderMillis < last && !done.has(m.folderMillis));
  if (gaps.length) {
    throw new MigrationHistoryError(
      `Migrations older than the last applied one were never applied (${gaps.map((g) => g.folderMillis).join(", ")}).`,
    );
  }
}

export async function applyMigrations(
  client: SqlClient,
  options: { folder?: string; upTo?: number } = {},
) {
  const all = migrationFiles(options.folder);
  const migrations = migrationFiles(options.folder, options.upTo);
  await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK_KEY]);
  try {
    return await applyLocked(client, all, migrations);
  } finally {
    await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]);
  }
}

async function applyLocked(client: SqlClient, all: MigrationMeta[], migrations: MigrationMeta[]) {
  const [{ schema, table }] = (
    await client.query(
      "select to_regnamespace('drizzle') is not null as schema, to_regclass('drizzle.__drizzle_migrations') is not null as table",
    )
  ).rows as { schema: boolean; table: boolean }[];
  if (!schema) await client.query('CREATE SCHEMA "drizzle"');
  if (!table) {
    await client.query(
      'CREATE TABLE "drizzle"."__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)',
    );
  }
  // Read under the lock: a run that waited sees what the other one applied.
  const applied = (
    await client.query('select hash, created_at from "drizzle"."__drizzle_migrations"')
  ).rows as { hash: string; created_at: string | number }[];
  checkHistory(all, applied);
  const after = applied.length ? Math.max(...applied.map((r) => Number(r.created_at))) : -Infinity;

  const done: number[] = [];
  for (const migration of migrations) {
    if (migration.folderMillis <= after) continue;
    await client.query("BEGIN");
    try {
      for (const statement of migration.sql) {
        if (!statement.trim()) continue;
        if (client.exec) await client.exec(statement);
        else await client.query(statement);
      }
      await client.query(
        'insert into "drizzle"."__drizzle_migrations" ("hash", "created_at") values ($1, $2)',
        [migration.hash, migration.folderMillis],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    done.push(migration.folderMillis);
  }
  return done.length;
}
