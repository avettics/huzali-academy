import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it, onTestFinished } from "vitest";

import { applyMigrations, MigrationHistoryError } from "@/database/apply-migrations";

import { createTestDatabase } from "../support/db";

// Each test builds whole databases in process; allow for slow machines.
describe("migrations", { timeout: 120_000 }, () => {
  it("apply cleanly to an empty database and create every table", async () => {
    const { client } = await createTestDatabase();
    const { rows } = await client.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' order by 1",
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      "admin_invitations",
      "admin_permissions",
      "admin_users",
      "application_access_tokens",
      "applications",
      "audit_events",
      "curriculum_modules",
      "editions",
      "enquiries",
      "enrollments",
      "fee_definitions",
      "fee_obligations",
      "intake_offerings",
      "intakes",
      "locations",
      "operational_settings",
      "payment_allocations",
      "payment_attempts",
      "payment_disputes",
      "payment_provider_events",
      "payment_refunds",
      "payment_reopenings",
      "payments",
      "people",
      "programmes",
      "rate_limit_buckets",
      "reconciliation_issues",
      "support_contributions",
      "support_refunds",
      "training_classes",
    ]);
    await client.close();
  });

  it("are recorded once and are safe to run again", async () => {
    const { client } = await createTestDatabase();
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    const { rows } = await client.query<{ n: number }>(
      "select count(*)::int as n from drizzle.__drizzle_migrations",
    );
    const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql"));
    expect(rows[0].n).toBe(files.length);
    await client.close();
  });

  it("record exactly what drizzle's own migrator records, and each runner continues the other", async () => {
    const ours = new PGlite();
    await applyMigrations(ours);
    const theirs = new PGlite();
    await migrate(drizzle(theirs), { migrationsFolder: "drizzle" });
    const bookkeeping = (c: PGlite) =>
      c.query<{ hash: string; created_at: string }>(
        "select hash, created_at::text from drizzle.__drizzle_migrations order by created_at",
      );
    expect((await bookkeeping(ours)).rows).toEqual((await bookkeeping(theirs)).rows);
    const shape = (c: PGlite) =>
      c.query(
        "select table_name, column_name, data_type, is_nullable from information_schema.columns where table_schema = 'public' order by 1, 2",
      );
    expect((await shape(ours)).rows).toEqual((await shape(theirs)).rows);
    // Either runner sees the other's work as done.
    expect(await applyMigrations(theirs)).toBe(0);
    await migrate(drizzle(ours), { migrationsFolder: "drizzle" });
    expect((await bookkeeping(ours)).rows).toHaveLength(
      readdirSync("drizzle").filter((f) => f.endsWith(".sql")).length,
    );
    // Part-way: applying up to 0007, then the rest, applies only what is pending.
    const stepwise = new PGlite();
    expect(await applyMigrations(stepwise, { upTo: 7 })).toBe(8);
    expect(await applyMigrations(stepwise)).toBe(
      readdirSync("drizzle").filter((f) => f.endsWith(".sql")).length - 8,
    );
    await Promise.all([ours.close(), theirs.close(), stepwise.close()]);
  });

  it("roll back a failing migration completely and record nothing for it", async () => {
    const client = new PGlite();
    const {
      mkdtempSync,
      rmSync,
      cpSync,
      writeFileSync: write,
      readFileSync: read,
    } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const folder = mkdtempSync(join(tmpdir(), "huzali-migrations-"));
    onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
    cpSync("drizzle", folder, { recursive: true });
    const journal = JSON.parse(read(join(folder, "meta/_journal.json"), "utf8"));
    const last = journal.entries.at(-1);
    journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: "9999_broken" });
    write(join(folder, "meta/_journal.json"), JSON.stringify(journal));
    write(
      join(folder, "9999_broken.sql"),
      'CREATE TABLE "should_not_exist" (id int);--> statement-breakpoint\nSELECT 1/0;',
    );
    await expect(applyMigrations(client, { folder })).rejects.toThrow();
    const { rows } = await client.query<{ n: number; t: string | null }>(
      "select (select count(*)::int from drizzle.__drizzle_migrations) as n, to_regclass('should_not_exist')::text as t",
    );
    expect(rows[0]).toEqual({ n: journal.entries.length - 1, t: null });
    await client.close();
  });

  it("refuse to run when the recorded history does not match the files, and change nothing", async () => {
    const count = async (c: PGlite) =>
      (await c.query<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))
        .rows[0].n;

    // An applied migration whose file was edited afterwards.
    const edited = new PGlite();
    await applyMigrations(edited, { upTo: 7 });
    await edited.query(
      "update drizzle.__drizzle_migrations set hash = 'not-the-file' where created_at = (select min(created_at) from drizzle.__drizzle_migrations)",
    );
    await expect(applyMigrations(edited)).rejects.toThrow(MigrationHistoryError);
    expect(await count(edited)).toBe(8);

    // An applied migration this build has no file for (a newer build ran first).
    const unknown = new PGlite();
    await applyMigrations(unknown, { upTo: 7 });
    await unknown.query(
      "insert into drizzle.__drizzle_migrations (hash, created_at) values ('x', 9999999999999)",
    );
    await expect(applyMigrations(unknown)).rejects.toThrow(/matches no local file/);
    expect(await count(unknown)).toBe(9);

    // A gap: an older migration missing below the last applied one.
    const gap = new PGlite();
    await applyMigrations(gap, { upTo: 7 });
    await gap.query(
      "delete from drizzle.__drizzle_migrations where created_at = (select created_at from drizzle.__drizzle_migrations order by created_at offset 2 limit 1)",
    );
    await expect(applyMigrations(gap)).rejects.toThrow(/never applied/);
    expect(await count(gap)).toBe(7);

    // Applying up to an older migration still accepts newer rows already applied.
    const ahead = new PGlite();
    await applyMigrations(ahead);
    expect(await applyMigrations(ahead, { upTo: 7 })).toBe(0);

    // The run lock is always released, also after a refusal.
    const { rows } = await edited.query<{ n: number }>(
      "select count(*)::int as n from pg_locks where locktype = 'advisory'",
    );
    expect(rows[0].n).toBe(0);
    await Promise.all([edited.close(), unknown.close(), gap.close(), ahead.close()]);
  });

  it("can roll 0008 back to the 0007 schema in an emergency, and apply it again", async () => {
    const rollback = readFileSync("docs/database/rollback-0008.sql", "utf8").replace(
      /^\\set .*$/m,
      "",
    );
    const shape = async (c: PGlite) =>
      (
        await c.query(
          `select table_name, column_name, data_type, is_nullable, column_default
             from information_schema.columns where table_schema = 'public'
           union all
           select conrelid::regclass::text, conname, contype::text, pg_get_constraintdef(oid), null
             from pg_constraint where connamespace = 'public'::regnamespace
           union all
           select tablename, indexname, 'index', indexdef, null from pg_indexes where schemaname = 'public'
           union all
           select event_object_table, trigger_name, action_timing, event_manipulation, null
             from information_schema.triggers where trigger_schema = 'public'
           union all
           select 'function', p.proname, md5(pg_get_functiondef(p.oid)), null, null
             from pg_proc p where p.pronamespace = 'public'::regnamespace
           order by 1, 2, 3, 4`,
        )
      ).rows;
    const at7 = new PGlite();
    await applyMigrations(at7, { upTo: 7 });
    const rolled = new PGlite();
    await applyMigrations(rolled, { upTo: 8 });
    await rolled.exec(rollback);
    expect(await shape(rolled)).toEqual(await shape(at7));
    expect(await applyMigrations(rolled, { upTo: 8 })).toBe(1);
    const full = new PGlite();
    await applyMigrations(full, { upTo: 8 });
    expect(await shape(rolled)).toEqual(await shape(full));
    await Promise.all([at7.close(), rolled.close(), full.close()]);
  });

  it("can roll 0009 back to the 0008 schema in an emergency, and apply it again", async () => {
    const rollback = readFileSync("docs/database/rollback-0009.sql", "utf8").replace(
      /^\\set .*$/m,
      "",
    );
    const shape = async (c: PGlite) =>
      (
        await c.query(
          `select table_name, column_name, data_type, is_nullable, column_default
             from information_schema.columns where table_schema = 'public'
           union all
           select conrelid::regclass::text, conname, contype::text, pg_get_constraintdef(oid), null
             from pg_constraint where connamespace = 'public'::regnamespace
           union all
           select tablename, indexname, 'index', indexdef, null from pg_indexes where schemaname = 'public'
           union all
           select event_object_table, trigger_name, action_timing, event_manipulation, null
             from information_schema.triggers where trigger_schema = 'public'
           union all
           select 'function', p.proname, md5(pg_get_functiondef(p.oid)), null, null
             from pg_proc p where p.pronamespace = 'public'::regnamespace
           order by 1, 2, 3, 4`,
        )
      ).rows;
    const at8 = new PGlite();
    await applyMigrations(at8, { upTo: 8 });
    const rolled = new PGlite();
    await applyMigrations(rolled);
    await rolled.exec(rollback);
    expect(await shape(rolled)).toEqual(await shape(at8));
    expect(await applyMigrations(rolled)).toBe(1);
    const full = new PGlite();
    await applyMigrations(full);
    expect(await shape(rolled)).toEqual(await shape(full));
    await Promise.all([at8.close(), rolled.close(), full.close()]);
  });

  it("never drop tables, types or columns, and never delete or insert rows", () => {
    const files = readdirSync("drizzle").filter((f) => f.endsWith(".sql"));
    const sql = files.map((f) => readFileSync(`drizzle/${f}`, "utf8")).join("\n");
    // Statements only, so "BEFORE TRUNCATE" in the audit-log guard does not count.
    // Replacing a constraint or relaxing NOT NULL is allowed; losing data is not.
    expect(sql).not.toMatch(
      /^\s*(DROP\s+(TABLE|TYPE|SCHEMA)|ALTER\s+TABLE\s+\S+\s+DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM|INSERT\s+INTO)\b/im,
    );
    // Backfills of existing rows only in migrations reviewed for them.
    const BACKFILLS = ["0004_simplified_application.sql"];
    for (const file of files.filter((f) => !BACKFILLS.includes(f))) {
      expect(readFileSync(`drizzle/${file}`, "utf8")).not.toMatch(/^\s*UPDATE\s+\S+\s+SET\b/im);
    }
  });

  it("carry existing applications and people into the three-field model without inventing data", async () => {
    // Apply 0000-0002 only, as on the database before this change.
    {
      const client = new PGlite();
      const run = (upTo?: number) => applyMigrations(client, { upTo });
      await run(2); // the schema as it was before the three-field application

      await client.exec(`
        insert into locations (name, slug, city, time_zone) values ('L', 'l', 'Nairobi', 'Africa/Nairobi');
        insert into editions (name, slug, sequence) values ('E', 'e', 1);
        insert into programmes (name, slug) values ('P', 'p');
        insert into intakes (edition_id, location_id, name, slug, time_zone)
          select e.id, l.id, 'I', 'i', 'Africa/Nairobi' from editions e, locations l;
        insert into intake_offerings (intake_id, programme_id) select i.id, p.id from intakes i, programmes p;
        insert into people (given_name, family_name, email) values ('Amina', 'Hassan', 'amina@example.test');
        insert into applications (reference, submission_key, offering_id, given_name, family_name, email, phone, privacy_notice_version, consented_at)
          select 'HZ-OLD1', gen_random_uuid(), id, 'Amina', 'Hassan', ' Amina@Example.test ', '+254712345678', 'v1', now() from intake_offerings;
      `);
      await run();

      const { rows: apps } = await client.query<Record<string, unknown>>(
        "select full_name, given_name, family_name, email from applications",
      );
      expect(apps).toEqual([
        {
          full_name: "Amina Hassan",
          given_name: "Amina",
          family_name: "Hassan",
          email: "amina@example.test",
        },
      ]);
      const { rows: people } = await client.query<Record<string, unknown>>(
        "select full_name, given_name, family_name from people",
      );
      expect(people).toEqual([
        { full_name: "Amina Hassan", given_name: "Amina", family_name: "Hassan" },
      ]);
      await client.close();
    }
  });

  it("refuse, rather than invent, a missing email on a live application", async () => {
    {
      const client = new PGlite();
      const run = (upTo?: number) => applyMigrations(client, { upTo });
      await run(2); // the schema as it was before the three-field application
      await client.exec(`
        insert into locations (name, slug, city, time_zone) values ('L', 'l', 'Nairobi', 'Africa/Nairobi');
        insert into editions (name, slug, sequence) values ('E', 'e', 1);
        insert into programmes (name, slug) values ('P', 'p');
        insert into intakes (edition_id, location_id, name, slug, time_zone)
          select e.id, l.id, 'I', 'i', 'Africa/Nairobi' from editions e, locations l;
        insert into intake_offerings (intake_id, programme_id) select i.id, p.id from intakes i, programmes p;
        insert into applications (reference, submission_key, offering_id, given_name, family_name, phone, privacy_notice_version, consented_at)
          select 'HZ-OLD2', gen_random_uuid(), id, 'No', 'Email', '+254712345679', 'v1', now() from intake_offerings;
      `);
      await run(3); // 'lapsed' is added and committed...
      await expect(run()).rejects.toThrow(); // ...but 0004 refuses the email-less row
      // Rolled back: the row is untouched and the new column does not exist.
      const { rows } = await client.query<{ n: number }>(
        "select count(*)::int as n from information_schema.columns where table_name = 'applications' and column_name = 'full_name'",
      );
      expect(rows[0].n).toBe(0);
      await client.close();
    }
  });
});
