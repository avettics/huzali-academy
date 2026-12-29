import { randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import * as schema from "@/database/schema";
import type { Database } from "@/database/types";
import { publishIntake } from "@/modules/academy/intakes";
import { submitApplication } from "@/modules/admissions/public";
import { databaseUnavailable } from "@/modules/maintenance/each-record";
import { maintenanceSteps, runMaintenance, type LogEntry } from "@/modules/maintenance/run";
import {
  lapseUnpaidApplications,
  startCheckout,
  verifyDueAttempts,
} from "@/modules/payments/online";
import { PaystackError, type PaystackClient } from "@/modules/payments/paystack";
import { reconcileRefunds } from "@/modules/payments/refunds";
import { processPendingEvents } from "@/modules/payments/webhooks";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { FakePaystack, payRegistrationFee } from "../support/paystack";

/*
 * One bad record must not stop the others (src/modules/maintenance/
 * each-record.ts). A database trigger makes a chosen record fail for real,
 * so transactions roll back exactly as they would in production.
 */
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

describe("maintenance records are independent", () => {
  let db: Database;
  let fake: FakePaystack;
  let paystack: PaystackClient;
  let n = 0;

  async function apply(submittedAt: Date) {
    n++;
    const { reference } = await submitApplication(
      { db, clientId: `198.51.100.${n}`, now: submittedAt },
      {
        submissionKey: randomUUID(),
        intakeSlug: "eastleigh-intake",
        programmeSlug: "beauty-training-programme",
        fullName: "Amina Hassan",
        phone: `0712 000 ${String(100 + n)}`,
        email: `applicant${n}@example.test`,
        privacyNoticeVersion: "v",
        privacyAcknowledged: true,
      },
    );
    const [row] = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.reference, reference));
    return row;
  }
  /* Applications with a checkout paid at Paystack but not yet confirmed here. */
  async function paidUnconfirmed(count: number) {
    const rows = [];
    for (let i = 0; i < count; i++) {
      const row = await apply(ago(3));
      await startCheckout(db, paystack, row, new Date(ago(2).getTime() + i * 1000));
      rows.push(row);
    }
    const attempts = await db
      .select()
      .from(schema.paymentAttempts)
      .orderBy(asc(schema.paymentAttempts.createdAt));
    for (const a of attempts) fake.settle(a.reference);
    return { rows, attempts };
  }
  /* Makes the database refuse one row of a table until healed. */
  async function poison(table: string, event: "INSERT" | "UPDATE", condition: string) {
    await db.execute(
      sql.raw(`CREATE FUNCTION test_poison() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF ${condition} THEN RAISE EXCEPTION 'amina@example.test' USING ERRCODE = 'data_exception'; END IF;
        RETURN NEW; END $$`),
    );
    await db.execute(
      sql.raw(
        `CREATE TRIGGER test_poison BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION test_poison()`,
      ),
    );
    return () => db.execute(sql.raw("DROP FUNCTION test_poison() CASCADE"));
  }
  const attempt = async (id: string) =>
    (await db.select().from(schema.paymentAttempts).where(eq(schema.paymentAttempts.id, id)))[0];
  async function run() {
    const logs: LogEntry[] = [];
    const summary = await runMaintenance({
      steps: maintenanceSteps(db, paystack),
      lock: { check: async () => true, release: async () => {} },
      log: (entry) => logs.push(entry),
      runId: "run-1",
    });
    return { ...summary, logs, step: (s: string) => summary.results.find((r) => r.step === s) };
  }

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    const admin: AdminContext = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(admin);
    await publishIntake(admin, setup.intake.id);
    await updateSetting(admin, "applications.privacyNoticeVersion", "v");
    await updateSetting(admin, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    fake = new FakePaystack();
    paystack = fake.client();
  });

  it("completes when every record succeeds, and does not repeat finished work", async () => {
    await paidUnconfirmed(2);
    const first = await run();
    expect(first).toMatchObject({ ok: true, outcome: "complete" });
    expect(first.step("paymentChecks")).toMatchObject({ status: "ok", count: 2 });
    fake.requests.length = 0;
    const second = await run();
    expect(second.step("paymentChecks")).toMatchObject({ status: "ok", count: 0 });
    expect(fake.requests.filter((r) => r.path.startsWith("/transaction/verify"))).toEqual([]);
    expect(await db.select().from(schema.payments)).toHaveLength(2);
  });

  it("confirms the other payments when one fails, reports it safely and retries it later", async () => {
    const { rows, attempts } = await paidUnconfirmed(3);
    const heal = await poison("payments", "INSERT", `NEW.application_id = '${rows[0].id}'`);

    const failing = await run();
    expect(failing).toMatchObject({ ok: false, outcome: "partial" });
    expect(failing.step("paymentChecks")).toMatchObject({
      status: "partial",
      count: 2,
      failedRecords: 1,
    });
    // Later steps still ran.
    expect(failing.step("redactClosed")).toMatchObject({ status: "ok" });
    expect(failing.logs.filter((l) => l.record)).toEqual([
      {
        level: "error",
        msg: "maintenance record failed; it will be retried",
        run: "run-1",
        step: "paymentChecks",
        record: attempts[0].id,
        error: { type: "DrizzleQueryError", code: "22000" },
      },
    ]);
    expect(failing.logs.at(-1)).toMatchObject({
      level: "error",
      msg: "maintenance finished; some records failed",
      outcome: "partial",
      steps: { paymentChecks: "partial" },
    });
    expect(JSON.stringify(failing.logs)).not.toMatch(/amina|example\.test|0712/i);

    // Nothing half-done: no payment, still open, and its next check is later.
    const failed = await attempt(attempts[0].id);
    expect(failed).toMatchObject({ status: "pending", checkCount: 1 });
    expect(failed.nextCheckAt!.getTime()).toBeGreaterThan(Date.now());
    expect(await db.select().from(schema.payments)).toHaveLength(2);
    expect((await run()).step("paymentChecks")).toMatchObject({ status: "ok", count: 0 });

    await heal();
    expect(await verifyDueAttempts(db, paystack, new Date(Date.now() + HOUR))).toBe(1);
    expect((await attempt(attempts[0].id)).status).toBe("succeeded");
  });

  it("tries a record that keeps failing less and less often", async () => {
    const { rows, attempts } = await paidUnconfirmed(1);
    await poison("payments", "INSERT", `NEW.application_id = '${rows[0].id}'`);
    const waits: number[] = [];
    let now = new Date();
    for (let i = 0; i < 12; i++) {
      const failures: string[] = [];
      await verifyDueAttempts(db, paystack, now, 50, (f) => failures.push(f.record));
      expect(failures).toEqual([attempts[0].id]);
      const next = (await attempt(attempts[0].id)).nextCheckAt!;
      waits.push((next.getTime() - now.getTime()) / 60_000);
      now = next;
    }
    expect(waits.slice(0, 3)).toEqual([10, 20, 40]);
    expect(waits.at(-1)).toBe(360);
  });

  it("does not let failing records at the front of the queue hold up the rest", async () => {
    const { rows, attempts } = await paidUnconfirmed(3);
    await poison("payments", "INSERT", `NEW.application_id IN ('${rows[0].id}', '${rows[1].id}')`);
    const failures: string[] = [];
    const batchOfTwo = () =>
      verifyDueAttempts(db, paystack, new Date(), 2, (f) => failures.push(f.record));
    expect(await batchOfTwo()).toBe(0);
    expect(failures).toEqual([attempts[0].id, attempts[1].id]);
    expect(await batchOfTwo()).toBe(1);
    expect((await attempt(attempts[2].id)).status).toBe("succeeded");
  });

  it("lapses and redacts the other applications when one fails", async () => {
    const [first, second] = [await apply(ago(80)), await apply(ago(79))];
    const heal = await poison(
      "applications",
      "UPDATE",
      `NEW.id = '${first.id}' AND NEW.status = 'lapsed'`,
    );
    const failures: string[] = [];
    expect(
      await lapseUnpaidApplications(db, paystack, new Date(), 100, (f) => failures.push(f.record)),
    ).toBe(1);
    expect(failures).toEqual([first.id]);
    const statuses = async () =>
      Object.fromEntries(
        (await db.select().from(schema.applications)).map((a) => [a.id, a.status]),
      );
    expect(await statuses()).toEqual({ [first.id]: "submitted", [second.id]: "lapsed" });
    await heal();
    expect(await lapseUnpaidApplications(db, paystack)).toBe(1);
  });

  it("applies the other refunds when one fails", async () => {
    const refunds = [];
    const payments: (typeof schema.payments.$inferSelect)[] = [];
    for (let i = 0; i < 2; i++) {
      const row = await apply(ago(3));
      const reference = (await payRegistrationFee(db, row.id, fake))!;
      refunds.push(fake.refund(reference, { status: "processed" }));
      const [payment] = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.providerReference, reference));
      payments.push(payment);
    }
    await poison("payment_refunds", "INSERT", `NEW.payment_id = '${payments[0].id}'`);
    const failures: string[] = [];
    expect(
      await reconcileRefunds(db, paystack, new Date(), 50, (f) => failures.push(f.record)),
    ).toBe(1);
    expect(failures).toEqual([`paystack refund ${refunds[0].id}`]);
    const after = await db.select().from(schema.payments);
    expect(after.find((p) => p.id === payments[0].id)!.status).toBe("confirmed");
    expect(after.find((p) => p.id === payments[1].id)!.status).toBe("refunded");
  });

  it("stops asking a Paystack that is down, fails the step, and catches up afterwards", async () => {
    await paidUnconfirmed(6);
    fake.failVerify = "network";
    fake.requests.length = 0;
    const down = await run();
    expect(down).toMatchObject({ ok: false, outcome: "failed" });
    expect(down.step("paymentChecks")).toMatchObject({ status: "failed", failedRecords: 3 });
    expect(fake.requests.filter((r) => r.path.startsWith("/transaction/verify"))).toHaveLength(3);
    // The steps that need no Paystack still ran.
    expect(down.step("lapseUnpaid")).toMatchObject({ status: "ok" });

    fake.failVerify = null;
    expect(await verifyDueAttempts(db, paystack, new Date(Date.now() + HOUR))).toBe(6);
    expect(await db.select().from(schema.payments)).toHaveLength(6);
  });

  it("gives up on a stored webhook after ten attempts, reporting each", async () => {
    await db.insert(schema.paymentProviderEvents).values({
      provider: "paystack",
      eventType: "charge.dispute.create",
      dedupeKey: "dispute",
      payload: { event: "charge.dispute.create", data: { id: "77" } },
    });
    fake.failLookups = "server";
    let failures = 0;
    for (let i = 0; i < 12; i++) {
      await processPendingEvents(db, paystack, new Date(), 50, () => failures++);
    }
    expect(failures).toBe(10);
  });
});

describe("telling an outage from a bad record", () => {
  it.each([
    [Object.assign(new Error("x"), { code: "57P01" }), true],
    [Object.assign(new Error("x"), { code: "08006" }), true],
    [Object.assign(new Error("x"), { code: "ECONNREFUSED" }), true],
    [new Error("Failed query", { cause: new Error("Connection terminated unexpectedly") }), true],
    [new Error("timeout exceeded when trying to connect"), true],
    [Object.assign(new Error("x"), { code: "57014" }), false], // statement timeout
    [Object.assign(new Error("x"), { code: "40P01" }), false], // deadlock
    [Object.assign(new Error("x"), { code: "23514" }), false],
    [new PaystackError("unreachable", "x"), false],
    [undefined, false],
  ])("%s -> %s", (error, expected) => {
    expect(databaseUnavailable(error)).toBe(expected);
  });
});
