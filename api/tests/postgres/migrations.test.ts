import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { applyMigrations, MIGRATION_LOCK_KEY, migrationFiles } from "@/database/apply-migrations";

import { createTemporaryDatabase, testDatabaseUrl } from "../support/postgres";

/*
 * The migration runner on a real PostgreSQL server: concurrent runs queue on
 * the advisory lock and apply each migration exactly once, and a failing
 * migration leaves nothing behind and releases the lock. Skipped unless
 * TEST_DATABASE_URL is set.
 */
describe.skipIf(!testDatabaseUrl)(
  "migration runner on real PostgreSQL",
  { timeout: 300_000 },
  () => {
    const drops: (() => Promise<void>)[] = [];
    afterAll(async () => {
      for (const drop of drops) await drop();
    });

    async function connect(url: string) {
      const client = new Client({ connectionString: url });
      await client.connect();
      return client;
    }

    it("serializes concurrent runs: every migration is applied and recorded exactly once", async () => {
      const temporary = await createTemporaryDatabase(2, { migrate: false });
      drops.push(temporary.drop);
      const clients = await Promise.all([1, 2, 3, 4].map(() => connect(temporary.directUrl)));
      try {
        const applied = await Promise.all(clients.map((c) => applyMigrations(c)));
        const files = migrationFiles();
        // One run applied everything; the others waited and found nothing to do.
        expect(applied.reduce((a, b) => a + b, 0)).toBe(files.length);
        expect(applied.filter((n) => n > 0)).toHaveLength(1);
        const { rows } = await clients[0].query<{ n: number; distinct_n: number }>(
          "select count(*)::int as n, count(distinct created_at)::int as distinct_n from drizzle.__drizzle_migrations",
        );
        expect(rows[0]).toEqual({ n: files.length, distinct_n: files.length });
        const locks = await clients[0].query<{ n: number }>(
          "select count(*)::int as n from pg_locks where locktype = 'advisory' and objid = $1",
          [MIGRATION_LOCK_KEY % 2 ** 32],
        );
        expect(locks.rows[0].n).toBe(0);
      } finally {
        await Promise.all(clients.map((c) => c.end()));
      }
    });

    it("rolls a failing migration back completely, releases the lock, and applies once fixed", async () => {
      const temporary = await createTemporaryDatabase(2);
      drops.push(temporary.drop);
      const folder = mkdtempSync(join(tmpdir(), "huzali-migrations-"));
      cpSync("drizzle", folder, { recursive: true });
      const journalPath = join(folder, "meta/_journal.json");
      const journal = JSON.parse(readFileSync(journalPath, "utf8"));
      const last = journal.entries.at(-1);
      journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: "9999_broken" });
      writeFileSync(journalPath, JSON.stringify(journal));
      writeFileSync(
        join(folder, "9999_broken.sql"),
        'CREATE TABLE "should_not_exist" (id int);--> statement-breakpoint\nSELECT 1/0;',
      );

      const first = await connect(temporary.directUrl);
      const other = await connect(temporary.directUrl);
      try {
        await expect(applyMigrations(first, { folder })).rejects.toMatchObject({ code: "22012" });
        const { rows } = await other.query<{ n: number; t: string | null }>(
          "select (select count(*)::int from drizzle.__drizzle_migrations) as n, to_regclass('should_not_exist')::text as t",
        );
        expect(rows[0]).toEqual({ n: journal.entries.length - 1, t: null });
        // Another session can take the lock at once: the failed run released it.
        const lock = await other.query<{ ok: boolean }>("select pg_try_advisory_lock($1) as ok", [
          MIGRATION_LOCK_KEY,
        ]);
        expect(lock.rows[0].ok).toBe(true);
        await other.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]);

        writeFileSync(join(folder, "9999_broken.sql"), 'CREATE TABLE "should_not_exist" (id int);');
        expect(await applyMigrations(first, { folder })).toBe(1);
        expect(await applyMigrations(other, { folder })).toBe(0);
      } finally {
        await Promise.all([first.end(), other.end()]);
      }
    });
  },
);
