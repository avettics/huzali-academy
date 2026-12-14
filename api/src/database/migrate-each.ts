import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/*
 * Applies migrations one per transaction. Drizzle's migrator applies every
 * pending migration in a single transaction, but some changes need an
 * earlier one committed first (PostgreSQL refuses to use an enum value in
 * the transaction that added it). So the migrator is run once per journal
 * entry, each time on a folder holding the migrations up to that entry; it
 * skips those already applied, so each run commits at most one migration.
 *
 * `upTo` limits how far to go (a journal index), for tests that need the
 * schema as it was before a migration.
 */
type Journal = { entries: { idx: number; tag: string }[] } & Record<string, unknown>;

export async function migrateEach(
  apply: (folder: string) => Promise<void>,
  options: { folder?: string; upTo?: number } = {},
) {
  const source = options.folder ?? "drizzle";
  const journal = JSON.parse(readFileSync(join(source, "meta/_journal.json"), "utf8")) as Journal;
  const entries = journal.entries.filter(
    (e) => options.upTo === undefined || e.idx <= options.upTo,
  );
  const staging = mkdtempSync(join(tmpdir(), "huzali-migrate-"));
  try {
    mkdirSync(join(staging, "meta"));
    for (let i = 0; i < entries.length; i++) {
      copyFileSync(join(source, `${entries[i].tag}.sql`), join(staging, `${entries[i].tag}.sql`));
      writeFileSync(
        join(staging, "meta/_journal.json"),
        JSON.stringify({ ...journal, entries: entries.slice(0, i + 1) }),
      );
      await apply(staging);
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
