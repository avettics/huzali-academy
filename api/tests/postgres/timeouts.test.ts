import { randomBytes, randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "@/app";
import * as schema from "@/database/schema";
import { createDatabase, type DatabaseHandle } from "@/database/client";
import { publishIntake } from "@/modules/academy/intakes";
import { submitApplication } from "@/modules/admissions/public";
import { maintenanceSteps, runMaintenance, type LogEntry } from "@/modules/maintenance/run";
import { startCheckout, verifyAttempt } from "@/modules/payments/online";
import { updateSetting } from "@/modules/settings/settings";
import { safeError } from "@/shared/safe-error";

import { testConfig, verifier } from "../support/app";
import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { FakeIdentity } from "../support/identity";
import { FakePaystack } from "../support/paystack";
import { createTemporaryDatabase } from "../support/postgres";

/*
 * The time limits docs/operations.md recommends for the runtime role, set
 * the same way (ALTER ROLE ... SET) but short, on a throwaway role: what
 * they stop, that the API recovers, and that ordinary work, the maintenance
 * connection and migrations are unaffected.
 */
const role = `huzali_limits_${randomBytes(4).toString("hex")}`;
const secret = randomBytes(16).toString("hex");
const applied = new Date("2026-12-20T09:00:00Z");
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => "ok",
    (error: unknown) => safeError(error).code,
  );

describe("database time limits on the runtime role", () => {
  let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
  let limitedUrl: string;
  let limited: DatabaseHandle;
  const lost: string[] = [];
  let n = 0;

  async function apply() {
    n++;
    const { reference } = await submitApplication(
      { db: limited.db, clientId: randomUUID(), now: applied },
      {
        submissionKey: randomUUID(),
        intakeSlug: "eastleigh-intake",
        programmeSlug: "beauty-training-programme",
        fullName: "Test Applicant",
        phone: `+2547${String(30_000_000 + n)}`,
        email: `limits${n}@example.test`,
        privacyNoticeVersion: "v",
        privacyAcknowledged: true,
      },
    );
    const [row] = await limited.db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.reference, reference));
    return row;
  }

  beforeAll(async () => {
    temporary = await createTemporaryDatabase(4);
    const { db, pool } = temporary;
    const ctx = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(ctx);
    await publishIntake(ctx, setup.intake.id);
    await updateSetting(ctx, "applications.privacyNoticeVersion", "v");
    await updateSetting(ctx, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    await pool.query(`CREATE ROLE ${role} LOGIN PASSWORD '${secret}'`);
    await pool.query(`GRANT ALL ON ALL TABLES IN SCHEMA public TO ${role}`);
    await pool.query(`GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO ${role}`);
    await pool.query(`ALTER ROLE ${role} SET statement_timeout = '1500ms'`);
    await pool.query(`ALTER ROLE ${role} SET lock_timeout = '500ms'`);
    await pool.query(`ALTER ROLE ${role} SET idle_in_transaction_session_timeout = '700ms'`);
    const url = new URL(temporary.directUrl);
    url.username = role;
    url.password = secret;
    limitedUrl = url.toString();
    limited = createDatabase({
      url: limitedUrl,
      maxConnections: 3,
      onConnectionLost: (error) => lost.push(error.message),
    });
  });
  afterAll(async () => {
    await limited?.close();
    await temporary?.pool.query(`DROP OWNED BY ${role}`);
    await temporary?.pool.query(`DROP ROLE ${role}`);
    await temporary?.drop();
  });

  it("ends a statement that runs too long, and the connection stays usable", async () => {
    expect(await codeOf(limited.db.execute(sql`select pg_sleep(30)`))).toBe("57014");
    await limited.ping();
  });

  it("gives up waiting for a lock: the caller gets a plain error, nothing is half done, a retry works", async () => {
    const application = await apply();
    const paystack = new FakePaystack().client();
    const blocker = await temporary.pool.connect();
    await blocker.query("begin");
    await blocker.query("select 1 from applications where id = $1 for update", [application.id]);

    expect(
      await codeOf(startCheckout(limited.db, paystack, application, new Date(+applied + 60_000))),
    ).toBe("55P03");
    expect(
      await limited.db
        .select()
        .from(schema.paymentAttempts)
        .where(eq(schema.paymentAttempts.applicationId, application.id)),
    ).toEqual([]);

    await blocker.query("rollback");
    blocker.release();
    const result = await startCheckout(
      limited.db,
      paystack,
      application,
      new Date(+applied + 60_000),
    );
    expect(result.status).toBe("redirect");
  });

  it("ends a transaction left idle, freeing its locks, and the pool replaces the connection", async () => {
    const application = await apply();
    let resume!: () => void;
    const held = new Promise<void>((resolve) => (resume = resolve));
    let locked!: () => void;
    const ready = new Promise<void>((resolve) => (locked = resolve));
    const abandoned = codeOf(
      limited.db.transaction(async (tx) => {
        await tx.execute(sql`select 1 from applications where id = ${application.id} for update`);
        locked();
        await held;
        await tx.execute(sql`select 1`);
      }),
    );
    await ready;
    // Waits only until PostgreSQL ends the idle session.
    await temporary.pool.query("select 1 from applications where id = $1 for update", [
      application.id,
    ]);
    resume();
    expect(await abandoned).not.toBe("ok");
    await Promise.all([limited.ping(), limited.ping(), limited.ping()]);
  });

  it("does not disturb an application, checkout, payment and maintenance run", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    const now = new Date(+applied + 60_000);
    await startCheckout(limited.db, paystack, application, now);
    const [attempt] = await limited.db
      .select()
      .from(schema.paymentAttempts)
      .where(eq(schema.paymentAttempts.applicationId, application.id));
    fake.settle(attempt.reference);
    expect(await verifyAttempt(limited.db, paystack, attempt, now)).toBe("succeeded");
    const { outcome } = await runMaintenance({
      steps: maintenanceSteps(limited.db, paystack),
      lock: { check: async () => true, release: async () => {} },
      log: () => {},
      runId: "limits",
    });
    expect(outcome).toBe("complete");
  });

  it("leaves maintenance its own statement limit, and migrations none", async () => {
    const show = async (handle: DatabaseHandle, name: string) => {
      const result = await handle.db.execute(sql.raw(`show ${name}`));
      return Object.values((result as unknown as { rows: Record<string, string>[] }).rows[0])[0];
    };
    const maintenance = createDatabase({
      url: limitedUrl,
      maxConnections: 1,
      statementTimeoutMs: 120_000,
    });
    expect(await show(maintenance, "statement_timeout")).toBe("2min");
    expect(await show(maintenance, "lock_timeout")).toBe("500ms");
    await maintenance.close();
    const { rows } = await temporary.pool.query("show statement_timeout");
    expect(rows[0].statement_timeout).toBe("0");
  });

  it("answers a request stopped by a limit with a generic error and logs only the code", async () => {
    const logs: string[] = [];
    const app = await buildApp({
      config: testConfig(),
      database: limited,
      identity: new FakeIdentity(),
      verifyToken: verifier,
      logger: { level: "info", stream: { write: (line: string) => void logs.push(line) } },
    });
    const blocker = await temporary.pool.connect();
    await blocker.query("begin");
    await blocker.query("lock table intakes in access exclusive mode");
    const blocked = await app.inject({ url: "/v1/public/academy/intakes" });
    expect(blocked.statusCode).toBe(500);
    expect(blocked.json().error).toMatchObject({
      code: "internal_error",
      message: "Something went wrong. Please try again.",
    });
    expect(blocked.body).not.toMatch(/lock|timeout|intakes/);
    expect(logs.join("")).toContain("55P03");
    expect(logs.join("")).not.toContain("select ");
    await blocker.query("rollback");
    blocker.release();
    expect((await app.inject({ url: "/v1/public/academy/intakes" })).statusCode).toBe(200);
    await app.close();
  });
});

describe("losing the database", () => {
  it("fails a request that waits 10 s for a connection, then recovers", async () => {
    const temporary = await createTemporaryDatabase(1);
    const handle = createDatabase({ url: temporary.directUrl, maxConnections: 1 });
    let release!: () => void;
    const busy = handle.db.transaction(() => new Promise<void>((resolve) => (release = resolve)));
    const started = Date.now();
    await expect(handle.ping()).rejects.toThrow();
    expect(Date.now() - started).toBeGreaterThan(9_000);
    release();
    await busy;
    await handle.ping();
    await handle.close();
    await temporary.drop();
  });

  it("stops a maintenance step at once instead of failing every record", async () => {
    const temporary = await createTemporaryDatabase(2);
    const { db, name } = temporary;
    const ctx = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(ctx);
    await publishIntake(ctx, setup.intake.id);
    await updateSetting(ctx, "applications.privacyNoticeVersion", "v");
    await updateSetting(ctx, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    const fake = new FakePaystack();
    const paystack = fake.client();
    for (let i = 0; i < 4; i++) {
      const { reference } = await submitApplication(
        { db, clientId: randomUUID(), now: applied },
        {
          submissionKey: randomUUID(),
          intakeSlug: "eastleigh-intake",
          programmeSlug: "beauty-training-programme",
          fullName: "Test Applicant",
          phone: `+2547${String(40_000_000 + i)}`,
          email: `gone${i}@example.test`,
          privacyNoticeVersion: "v",
          privacyAcknowledged: true,
        },
      );
      const [row] = await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.reference, reference));
      await startCheckout(db, paystack, row, applied);
    }
    // The database goes away while the second payment is being verified.
    const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await admin.connect();
    let asked = 0;
    const logs: LogEntry[] = [];
    const { outcome, results } = await runMaintenance({
      steps: maintenanceSteps(db, {
        ...paystack,
        async verify(reference) {
          if (++asked === 2) await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
          return paystack.verify(reference);
        },
      }),
      lock: { check: async () => true, release: async () => {} },
      log: (entry) => logs.push(entry),
      runId: "gone",
    });
    await admin.end();
    expect(asked).toBe(2);
    expect(outcome).toBe("failed");
    expect(results.find((r) => r.step === "paymentChecks")).toMatchObject({ status: "failed" });
    expect(JSON.stringify(logs)).not.toContain("example.test");
    await temporary.drop();
  });
});
