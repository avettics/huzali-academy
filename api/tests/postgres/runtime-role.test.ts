import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "@/app";
import { createDatabase, type DatabaseHandle } from "@/database/client";

import { call, sessionToken, testConfig, verifier } from "../support/app";
import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { FakeIdentity } from "../support/identity";
import { payRegistrationFee } from "../support/paystack";
import { requiredTestUrl } from "../support/postgres";

/*
 * Verifies docs/database/least-privilege-roles.sql: the whole Admissions
 * workflow runs over HTTP while connected as huzali_runtime, and the role
 * cannot change the schema, rewrite audit history, delete financial records
 * or read migration history. Needs a DISPOSABLE database whose name starts
 * with huzali_roles_test, migrated and with the role script applied:
 *   TEST_RUNTIME_DATABASE_URL   (as huzali_runtime)
 *   TEST_MIGRATOR_DATABASE_URL  (as huzali_migrator)
 * It writes test rows, so it refuses any other database.
 */
const runtimeUrl = requiredTestUrl("TEST_RUNTIME_DATABASE_URL");
const migratorUrl = requiredTestUrl("TEST_MIGRATOR_DATABASE_URL");

describe("least-privilege runtime role", () => {
  let database: DatabaseHandle;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let token: string;

  const admin = (
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    payload?: unknown,
    headers?: Record<string, string>,
  ) => call(app, { method, url: `/v1/admin${url}`, token, payload: payload as never, headers });
  const ok = async (response: Promise<Awaited<ReturnType<typeof call>>>) => {
    const r = await response;
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    return r.body?.data;
  };
  const deniedCode = async (statement: string, url = runtimeUrl!) => {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      await client.query(statement);
      return "allowed";
    } catch (error) {
      return (error as { code?: string }).code;
    } finally {
      await client.end();
    }
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
    database = createDatabase({ url: runtimeUrl!, maxConnections: 4 });
    const result = (await database.db.execute(
      sql`select current_database() as db, current_user as role`,
    )) as unknown as { rows: { db: string; role: string }[] };
    const [{ db: name, role }] = result.rows;
    if (!name.startsWith("huzali_roles_test")) throw new Error(`Refusing to write to "${name}".`);
    expect(role).toBe("huzali_runtime");
    app = await buildApp({
      config: testConfig(),
      database,
      identity: new FakeIdentity(),
      verifyToken: verifier,
      logger: false,
    });
    token = sessionToken((await signInAdmin(database.db, ALL_PERMISSIONS)).clerkUserId);
  });
  afterAll(async () => {
    await app?.close();
    vi.useRealTimers();
  });

  it("runs the Admissions workflow as huzali_runtime", async () => {
    const s = randomUUID().slice(0, 8);
    const location = await ok(
      admin("POST", "/academy/locations", {
        name: `L ${s}`,
        slug: `l-${s}`,
        city: "Nairobi",
        timeZone: "Africa/Nairobi",
      }),
    );
    const edition = await ok(
      admin("POST", "/academy/editions", {
        name: `E ${s}`,
        slug: `e-${s}`,
        sequence: Math.floor(Math.random() * 1000) + 1,
      }),
    );
    const intake = await ok(
      admin("POST", "/academy/intakes", {
        editionId: edition.id,
        locationId: location.id,
        name: `I ${s}`,
        slug: `i-${s}`,
        enrollmentOpensOn: "2026-12-14",
        enrollmentClosesOn: "2027-01-31",
      }),
    );
    const programme = await ok(
      admin("POST", "/academy/programmes", { name: `P ${s}`, slug: `p-${s}` }),
    );
    const module = await ok(
      admin("POST", `/academy/programmes/${programme.id}/curriculum`, { title: "Module" }),
    );
    expect((await admin("DELETE", `/academy/curriculum/${module.id}`)).status).toBe(204); // DELETE granted
    const offering = await ok(
      admin("POST", `/academy/intakes/${intake.id}/offerings`, { programmeId: programme.id }),
    );
    await ok(
      admin("POST", "/academy/fees", {
        intakeId: intake.id,
        kind: "registration",
        amount: "9,999",
      }),
    );
    await ok(admin("POST", `/academy/intakes/${intake.id}/transitions`, { status: "published" }));
    await ok(admin("PUT", "/settings/applications.privacyNoticeVersion", { value: "roles-test" }));
    await ok(
      admin("PUT", "/settings/applications.privacyNoticeUrl", {
        value: "https://academy.example.test/privacy",
      }),
    );

    const phone = `07${String(Date.now()).slice(-8)}`;
    const application = await ok(
      call(app, {
        method: "POST",
        url: "/v1/public/academy/applications",
        remoteAddress: "192.0.2.50",
        payload: {
          submissionKey: randomUUID(),
          intakeSlug: `i-${s}`,
          programmeSlug: `p-${s}`,
          fullName: "Test Runtime",
          phone,
          email: `runtime-${s}@example.test`,
          privacyNoticeVersion: "roles-test",
          privacyAcknowledged: true,
        },
      }),
    );
    const current = await call(app, {
      method: "GET",
      url: "/v1/public/academy/applications/current",
      remoteAddress: "192.0.2.50",
      headers: { authorization: `Bearer ${(application as { accessToken: string }).accessToken}` },
    });
    expect(current.status).toBe(200);
    const [listed] = (await ok(
      admin("GET", `/academy/applications?offeringId=${offering.id}`),
    )) as { id: string }[];
    // Online payment (mocked Paystack) through the runtime role: attempt, payment, allocation.
    await payRegistrationFee(database.db, listed.id);
    await ok(admin("POST", `/academy/applications/${listed.id}/decisions`, { decision: "accept" }));
    await ok(admin("POST", "/academy/enrollments", { applicationId: listed.id }));
    // Webhook events and staff re-checks are writable by the runtime role too.
    const [attempt] = (await ok(
      admin("GET", `/academy/applications/${listed.id}/payment-attempts`),
    )) as { id: string; status: string }[];
    expect(attempt.status).toBe("succeeded");
    expect(
      ((await ok(admin("GET", "/audit?limit=5"))) as { events: unknown[] }).events.length,
    ).toBe(5);
  });

  it("denies schema changes, audit rewrites, financial deletes and migration history", async () => {
    expect(await deniedCode("UPDATE audit_events SET action = 'x'")).toBe("42501");
    expect(await deniedCode("DELETE FROM audit_events")).toBe("42501");
    expect(await deniedCode("DELETE FROM payments")).toBe("42501");
    expect(await deniedCode("DELETE FROM payment_attempts")).toBe("42501");
    expect(await deniedCode("DELETE FROM payment_provider_events")).toBe("42501");
    expect(await deniedCode("DELETE FROM reconciliation_issues")).toBe("42501");
    expect(await deniedCode("DELETE FROM applications")).toBe("42501");
    expect(await deniedCode("TRUNCATE rate_limit_buckets")).toBe("42501");
    expect(await deniedCode("CREATE TABLE intruder (id int)")).toBe("42501");
    expect(await deniedCode("DROP TABLE applications")).toBe("42501");
    expect(await deniedCode("ALTER TABLE payments DISABLE TRIGGER ALL")).toBe("42501");
    expect(await deniedCode("SELECT * FROM drizzle.__drizzle_migrations")).toBe("42501");
  });

  it("lets the migrator add tables that the runtime can then use", async () => {
    expect(await deniedCode("CREATE TABLE roles_probe (id int)", migratorUrl)).toBe("allowed");
    try {
      expect(await deniedCode("INSERT INTO roles_probe VALUES (1)")).toBe("allowed");
      expect(await deniedCode("DELETE FROM roles_probe")).toBe("42501");
    } finally {
      await deniedCode("DROP TABLE roles_probe", migratorUrl);
    }
  });
});
