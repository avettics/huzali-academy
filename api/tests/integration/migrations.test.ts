import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it } from "vitest";

import { migrateEach } from "@/database/migrate-each";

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
      "payment_provider_events",
      "payments",
      "people",
      "programmes",
      "rate_limit_buckets",
      "reconciliation_issues",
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
      const run = (upTo?: number) =>
        migrateEach((folder) => migrate(drizzle(client), { migrationsFolder: folder }), { upTo });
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
      const run = (upTo?: number) =>
        migrateEach((folder) => migrate(drizzle(client), { migrationsFolder: folder }), { upTo });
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
