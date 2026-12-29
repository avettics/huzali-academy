import { randomUUID } from "node:crypto";

import { DrizzleQueryError, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import {
  applications,
  auditEvents,
  feeObligations,
  paymentAttempts,
  rateLimitBuckets,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { publishIntake } from "@/modules/academy/intakes";
import { submitApplication } from "@/modules/admissions/public";
import {
  maintenanceSteps,
  runMaintenance,
  safeError,
  startWatchdog,
  type LogEntry,
  type MaintenanceStep,
  type RunLock,
} from "@/modules/maintenance/run";
import { startCheckout } from "@/modules/payments/online";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { FakePaystack } from "../support/paystack";

/*
 * The maintenance runner on an isolated in-process PostgreSQL (PGlite), with
 * online payment OFF (no Paystack client), as in production today. The run
 * lock itself needs a real server session: tests/postgres/maintenance.test.ts.
 */

const NOTICE = "test-notice-v1";
const RUN = "run-1";
/* A clock that advances 5 ms on every reading, so durations are predictable. */
function steppingClock(start = new Date("2026-12-20T00:00:00Z")) {
  let t = start.getTime();
  return () => {
    const at = new Date(t);
    t += 5;
    return at;
  };
}
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

function heldLock(): RunLock & { drop(): void; released: boolean } {
  let alive = true;
  const lock = {
    released: false,
    drop: () => {
      alive = false;
    },
    check: async () => alive,
    release: async () => {
      lock.released = true;
    },
  };
  return lock;
}

describe("scheduled maintenance (payments off)", () => {
  let db: Database;
  let admin: AdminContext;
  let logs: LogEntry[];
  const log = (entry: LogEntry) => logs.push(entry);
  let n = 0;

  async function apply(submittedAt: Date) {
    n++;
    const submitted = await submitApplication(
      { db, clientId: `198.51.100.${n}`, now: submittedAt },
      {
        submissionKey: randomUUID(),
        intakeSlug: "eastleigh-intake",
        programmeSlug: "beauty-training-programme",
        fullName: "Amina Hassan",
        phone: `0712 000 ${String(100 + n)}`,
        email: `applicant${n}@example.test`,
        privacyNoticeVersion: NOTICE,
        privacyAcknowledged: true,
      },
    );
    const [row] = await db
      .select()
      .from(applications)
      .where(eq(applications.reference, submitted.reference));
    return { row, token: submitted.accessToken };
  }
  const statusOf = async (id: string) =>
    (await db.select().from(applications).where(eq(applications.id, id)))[0].status;

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(admin);
    await publishIntake(admin, setup.intake.id);
    await updateSetting(admin, "applications.privacyNoticeVersion", NOTICE);
    await updateSetting(admin, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    logs = [];
  });

  it("skips the payment steps, lapses only safely, prunes old counters and logs no personal data", async () => {
    const unpaid = await apply(hoursAgo(72));
    // A checkout was opened before payments were switched off: its outcome is
    // unknown, so the application must not lapse.
    const paying = await apply(hoursAgo(72));
    await startCheckout(db, new FakePaystack().client(), paying.row, hoursAgo(71));
    const recent = await apply(hoursAgo(1));
    await db.insert(rateLimitBuckets).values([
      { key: "old", windowStartedAt: hoursAgo(25), count: 3 },
      { key: "fresh", windowStartedAt: hoursAgo(1), count: 1 },
    ]);

    const lock = heldLock();
    const { ok, results, durationMs, startedAt, finishedAt } = await runMaintenance({
      steps: maintenanceSteps(db, null),
      lock,
      log,
      runId: RUN,
      now: steppingClock(),
    });

    expect(ok).toBe(true);
    const off = "online payment is not configured";
    expect(results).toEqual([
      { step: "paystackEvents", status: "skipped", reason: off },
      { step: "paymentChecks", status: "skipped", reason: off },
      { step: "refundChecks", status: "skipped", reason: off },
      { step: "disputeChecks", status: "skipped", reason: off },
      { step: "supportChecks", status: "skipped", reason: off },
      { step: "supportRefundChecks", status: "skipped", reason: off },
      { step: "lapseUnpaid", status: "ok", count: 1, durationMs: 5 },
      { step: "pruneRateLimits", status: "ok", count: null, durationMs: 5 },
      { step: "redactClosed", status: "ok", count: 0, durationMs: 5 },
    ]);
    expect(startedAt.toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(durationMs).toBe(finishedAt.getTime() - startedAt.getTime());
    expect(await statusOf(unpaid.row.id)).toBe("lapsed");
    expect(await statusOf(paying.row.id)).toBe("submitted");
    expect(await statusOf(recent.row.id)).toBe("submitted");
    const [attempt] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.applicationId, paying.row.id));
    expect(attempt.status).toBe("pending");
    const [obligation] = await db
      .select()
      .from(feeObligations)
      .where(eq(feeObligations.applicationId, paying.row.id));
    expect(obligation.status).toBe("outstanding");
    // Counters older than a day go (including those from the 72-hour-old
    // submissions); recent ones stay.
    const buckets = await db.select().from(rateLimitBuckets);
    expect(buckets.map((b) => b.key)).not.toContain("old");
    expect(buckets.map((b) => b.key)).toContain("fresh");
    expect(buckets.every((b) => b.windowStartedAt > hoursAgo(24))).toBe(true);
    const lapsedAudit = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "application.lapsed"));
    expect(lapsedAudit).toHaveLength(1);
    expect(lapsedAudit[0].actorKind).toBe("system");

    // One line per step, then the summary; every line names the run.
    const skipped = (step: string) => ({
      level: "info",
      msg: "maintenance step skipped",
      run: RUN,
      step,
      reason: off,
    });
    const done = (step: string, count: number | null) => ({
      level: "info",
      msg: "maintenance step done",
      run: RUN,
      step,
      count,
      durationMs: 5,
    });
    expect(logs).toEqual([
      skipped("paystackEvents"),
      skipped("paymentChecks"),
      skipped("refundChecks"),
      skipped("disputeChecks"),
      skipped("supportChecks"),
      skipped("supportRefundChecks"),
      done("lapseUnpaid", 1),
      done("pruneRateLimits", null),
      done("redactClosed", 0),
      {
        level: "info",
        msg: "maintenance complete",
        outcome: "complete",
        run: RUN,
        startedAt: "2026-12-20T00:00:00.000Z",
        finishedAt: "2026-12-20T00:00:00.035Z",
        durationMs: 35,
        steps: {
          paystackEvents: "skipped",
          paymentChecks: "skipped",
          refundChecks: "skipped",
          supportChecks: "skipped",
          supportRefundChecks: "skipped",
          disputeChecks: "skipped",
          lapseUnpaid: 1,
          pruneRateLimits: "done",
          redactClosed: 0,
        },
      },
    ]);
    const text = JSON.stringify(logs);
    for (const secret of ["Amina", "example.test", "0712", unpaid.token, unpaid.row.reference]) {
      expect(text).not.toContain(secret);
    }
  });

  it("is idempotent: a second run changes nothing", async () => {
    await apply(hoursAgo(72));
    await runMaintenance({
      steps: maintenanceSteps(db, null),
      lock: heldLock(),
      log,
      runId: RUN,
    });
    const auditBefore = (await db.select().from(auditEvents)).length;
    const again = await runMaintenance({
      steps: maintenanceSteps(db, null),
      lock: heldLock(),
      log,
      runId: "run-2",
    });
    expect(again.results.find((r) => r.step === "lapseUnpaid")).toMatchObject({
      step: "lapseUnpaid",
      status: "ok",
      count: 0,
    });
    expect((await db.select().from(auditEvents)).length).toBe(auditBefore);
  });

  it("runs every step even when one fails, and reports the run as failed", async () => {
    const ran: string[] = [];
    const steps: MaintenanceStep[] = [
      { name: "first", run: async () => (ran.push("first"), 1) },
      {
        name: "broken",
        run: async () => {
          ran.push("broken");
          throw new DrizzleQueryError(
            "update applications set full_name = $1 where email = $2",
            ["Amina Hassan", "amina@example.test"],
            new Error("connection reset"),
          );
        },
      },
      { name: "third", run: async () => (ran.push("third"), 2) },
    ];
    const { ok, results } = await runMaintenance({
      steps,
      lock: heldLock(),
      log,
      runId: RUN,
      now: steppingClock(),
    });
    expect(ok).toBe(false);
    expect(ran).toEqual(["first", "broken", "third"]);
    expect(results.map((r) => r.status)).toEqual(["ok", "failed", "ok"]);
    expect(logs.find((l) => l.step === "broken")).toEqual({
      level: "error",
      msg: "maintenance step failed",
      run: RUN,
      step: "broken",
      durationMs: 5,
      error: { type: "DrizzleQueryError" },
    });
    expect(logs.at(-1)).toMatchObject({
      level: "error",
      msg: "maintenance finished with failures",
      run: RUN,
      steps: { first: 1, broken: "failed", third: 2 },
    });
    const text = JSON.stringify(logs);
    expect(text).not.toContain("Amina");
    expect(text).not.toContain("example.test");
    expect(text).not.toContain("full_name");
  });

  it("stops before the next step once the run lock is lost", async () => {
    const lock = heldLock();
    const ran: string[] = [];
    const steps: MaintenanceStep[] = [
      { name: "a", run: async () => (ran.push("a"), lock.drop(), 0) },
      { name: "b", run: async () => (ran.push("b"), 0) },
      { name: "c", run: async () => (ran.push("c"), 0) },
    ];
    const { ok, results } = await runMaintenance({ steps, lock, log, runId: RUN });
    expect(ok).toBe(false);
    expect(ran).toEqual(["a"]);
    expect(results.map((r) => r.status)).toEqual(["ok", "not_run", "not_run"]);
    expect(logs[1]).toMatchObject({
      level: "error",
      msg: "run lock lost; remaining steps not run",
      run: RUN,
      step: "b",
    });
  });
});

describe("safe error logging", () => {
  it("keeps only the SQLSTATE and object names of a database error", () => {
    const pgError = Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
      code: "23505",
      constraint: "admin_users_email_key",
      table: "admin_users",
      detail: "Key (lower(email))=(amina@example.test) already exists.",
    });
    const wrapped = new DrizzleQueryError("insert ...", ["amina@example.test"], pgError);
    expect(safeError(wrapped)).toEqual({
      type: "DrizzleQueryError",
      code: "23505",
      constraint: "admin_users_email_key",
      table: "admin_users",
    });
  });

  it("drops the message of a failed query without a database cause", () => {
    const e = new DrizzleQueryError("select ...", ["0712000101"], new Error("boom"));
    expect(safeError(e)).toEqual({ type: "DrizzleQueryError" });
  });

  it("removes connection strings, email addresses and long numbers from other errors", () => {
    const e = Object.assign(
      new Error(
        "connect failed for postgresql://huzali_runtime:pw@ep-x.neon.tech/huzali_db (amina@example.test, +254 712 000 101)",
      ),
      { code: "ECONNREFUSED" },
    );
    const safe = safeError(e);
    expect(safe.code).toBe("ECONNREFUSED");
    expect(safe.message).not.toMatch(/pw@|neon\.tech|example\.test|712/);
    expect(safe.message).toContain("<url>");
  });
});

describe("watchdog", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires after the timeout unless cancelled", () => {
    vi.useFakeTimers();
    const fired = vi.fn();
    const stuck = startWatchdog(480_000, fired);
    vi.advanceTimersByTime(479_999);
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledOnce();
    stuck.cancel();

    const finished = vi.fn();
    startWatchdog(480_000, finished).cancel();
    vi.advanceTimersByTime(600_000);
    expect(finished).not.toHaveBeenCalled();
  });
});
