import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import type { TestProject } from "vitest/node";

import { applyMigrations } from "../../src/database/apply-migrations";

declare module "vitest" {
  export interface ProvidedContext {
    migratedSnapshot: string;
  }
}

/*
 * Runs once per test run: migrates one in-process database with the real
 * migration runner and saves it. createTestDatabase() starts every isolated
 * test database from this copy, which is several times faster than running
 * initdb and every migration again for each test.
 */
export default async function setup(project: TestProject) {
  const folder = mkdtempSync(join(tmpdir(), "huzali-snapshot-"));
  const file = join(folder, "migrated.tar");
  const client = new PGlite();
  await applyMigrations(client);
  const dump = await client.dumpDataDir("none");
  await client.close();
  writeFileSync(file, Buffer.from(await dump.arrayBuffer()));
  project.provide("migratedSnapshot", file);
  return () => rmSync(folder, { recursive: true, force: true });
}
