import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applications } from "@/database/schema";
import { createDatabase, type DatabaseHandle } from "@/database/client";
import { publishIntake } from "@/modules/academy/intakes";
import { submitApplication } from "@/modules/admissions/public";
import { MAINTENANCE_LOCK_KEY } from "@/modules/maintenance/run";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";

/*
 * The built maintenance job (dist/maintenance.js) as a real process,
 * connected as huzali_runtime with the production grants. Needs a
 * DISPOSABLE database whose name starts with huzali_roles_test, migrated and
 * with docs/database/least-privilege-roles.sql applied, over DIRECT
 * connections:
 *   TEST_MAINTENANCE_RUNTIME_URL   (as huzali_runtime)
 *   TEST_MAINTENANCE_MIGRATOR_URL  (as huzali_migrator)
 * It writes test rows and briefly revokes one grant, so it refuses any other
 * database.
 */
const runtimeUrl = process.env.TEST_MAINTENANCE_RUNTIME_URL;
const migratorUrl = process.env.TEST_MAINTENANCE_MIGRATOR_URL;
const API_DIR = new URL("../..", import.meta.url).pathname;
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

type Run = {
  code: number | null;
  signal: string | null;
  out: string;
  logs: Record<string, unknown>[];
};

function start(env: Record<string, string>) {
  const child = spawn(process.execPath, ["--enable-source-maps", "dist/maintenance.js"], {
    cwd: API_DIR,
    env: { PATH: process.env.PATH ?? "", NODE_ENV: "production", ...env },
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  const done = new Promise<Run>((resolve) =>
    child.on("exit", (code, signal) =>
      resolve({
        code,
        signal,
        out,
        logs: out
          .split("\n")
          .filter((l) => l.startsWith("{"))
          .map((l) => JSON.parse(l) as Record<string, unknown>),
      }),
    ),
  );
  return { child, done };
}
const run = (env: Record<string, string> = {}) => start({ DATABASE_URL: runtimeUrl!, ...env }).done;
const SUMMARIES = ["maintenance complete", "maintenance finished with failures"];
const summaryOf = (r: Run) => r.logs.find((l) => SUMMARIES.includes(String(l.msg)));
const lineOf = (r: Run, msg: string) => r.logs.find((l) => l.msg === msg);
/* Every line names the same run; the first says it started, the last gives the exit code. */
function expectRunFraming(r: Run, exitCode: number) {
  const ids = new Set(r.logs.map((l) => l.run));
  expect(ids.size, r.out).toBe(1);
  expect(String([...ids][0])).toMatch(/^[0-9a-f-]{36}$/);
  expect(r.logs[0]).toMatchObject({ level: "info", msg: "maintenance started" });
  expect(typeof r.logs[0].startedAt).toBe("string");
  expect(r.logs.at(-1)).toMatchObject({ msg: "maintenance exiting", exitCode });
}

describe.skipIf(!runtimeUrl || !migratorUrl)(
  "maintenance job as a process (huzali_runtime)",
  () => {
    let migrator: pg.Client;
    let runtime: DatabaseHandle;
    let n = 0;
    const secrets: string[] = [];

    const lockHolders = async () =>
      Number(
        (
          await migrator.query(
            `select count(*)::int n from pg_locks
            where locktype = 'advisory' and granted
              and ((classid::bigint << 32) | objid::bigint) = $1::bigint and objsubid = 1`,
            [MAINTENANCE_LOCK_KEY],
          )
        ).rows[0].n,
      );
    async function until(check: () => Promise<boolean>, ms = 15_000) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (await check()) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("timed out waiting");
    }
    async function apply(submittedAt: Date) {
      n++;
      const email = `maint${n}-${randomUUID().slice(0, 6)}@example.test`;
      const phone = `0712 555 ${String(100 + n)}`;
      secrets.push(email, phone);
      const submitted = await submitApplication(
        { db: runtime.db, clientId: `203.0.113.${n}`, now: submittedAt },
        {
          submissionKey: randomUUID(),
          intakeSlug: "eastleigh-intake",
          programmeSlug: "beauty-training-programme",
          fullName: "Zawadi Maintenance",
          phone,
          email,
          privacyNoticeVersion: "test-notice-v1",
          privacyAcknowledged: true,
        },
      );
      secrets.push(submitted.accessToken);
      return submitted.reference;
    }
    const statusOf = async (reference: string) =>
      (await runtime.db.select().from(applications).where(eq(applications.reference, reference)))[0]
        .status;
    const staleCounter = async (key: string) =>
      migrator.query(
        "insert into rate_limit_buckets (key, window_started_at, count) values ($1, now() - interval '2 days', 1)",
        [key],
      );
    const counterExists = async (key: string) =>
      (await migrator.query("select 1 from rate_limit_buckets where key = $1", [key])).rowCount ===
      1;
    /* Holds rate_limit_buckets exclusively, so a run stalls at the prune step. */
    async function blockPrune() {
      const blocker = new pg.Client({ connectionString: migratorUrl });
      await blocker.connect();
      await blocker.query("begin");
      await blocker.query("lock table rate_limit_buckets in access exclusive mode");
      return async () => {
        await blocker.query("commit").catch(() => {});
        await blocker.end();
      };
    }
    const expectNoSecrets = (r: Run) => {
      const password = new URL(runtimeUrl!).password;
      expect(r.out).not.toContain(password);
      expect(r.out).not.toContain("postgresql://");
      for (const s of secrets) expect(r.out).not.toContain(s);
      expect(r.out).not.toContain("Zawadi");
    };

    beforeAll(async () => {
      for (const url of [runtimeUrl!, migratorUrl!]) {
        if (!new URL(url).pathname.slice(1).startsWith("huzali_roles_test")) {
          throw new Error(
            "Maintenance process tests need a disposable huzali_roles_test* database.",
          );
        }
        if (new URL(url).hostname.includes("-pooler.")) {
          throw new Error("Use direct connections for the maintenance process tests.");
        }
      }
      execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: API_DIR, stdio: "ignore" });
      migrator = new pg.Client({ connectionString: migratorUrl });
      await migrator.connect();
      expect((await migrator.query("select current_user u")).rows[0].u).toBe("huzali_migrator");
      runtime = createDatabase({ url: runtimeUrl!, maxConnections: 2 });
      const ctx = { db: runtime.db, actor: (await signInAdmin(runtime.db, ALL_PERMISSIONS)).actor };
      const setup = await configureEastleigh(ctx);
      await publishIntake(ctx, setup.intake.id);
      await updateSetting(ctx, "applications.privacyNoticeVersion", "test-notice-v1");
      await updateSetting(ctx, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    });

    afterAll(async () => {
      await runtime?.close();
      await migrator?.end();
    });

    it("completes as huzali_runtime with payments off: lapses, prunes, exits 0, releases the lock", async () => {
      const overdue = await apply(hoursAgo(72));
      const recent = await apply(hoursAgo(1));
      await staleCounter("stale-1");

      const r = await run();

      expect(r.code, r.out).toBe(0);
      expectRunFraming(r, 0);
      expect(summaryOf(r)).toMatchObject({
        level: "info",
        msg: "maintenance complete",
        steps: {
          paystackEvents: "skipped",
          paymentChecks: "skipped",
          refundChecks: "skipped",
          disputeChecks: "skipped",
          supportChecks: "skipped",
          supportRefundChecks: "skipped",
          lapseUnpaid: 1,
          pruneRateLimits: "done",
          redactClosed: 0,
        },
      });
      const summary = summaryOf(r)!;
      expect(Date.parse(String(summary.finishedAt))).toBeGreaterThanOrEqual(
        Date.parse(String(summary.startedAt)),
      );
      expect(typeof summary.durationMs).toBe("number");
      // One line per step, each with its outcome.
      expect(
        r.logs.filter((l) => String(l.msg).startsWith("maintenance step")).map((l) => l.step),
      ).toEqual([
        "paystackEvents",
        "paymentChecks",
        "refundChecks",
        "disputeChecks",
        "supportChecks",
        "supportRefundChecks",
        "lapseUnpaid",
        "pruneRateLimits",
        "redactClosed",
      ]);
      expect(lineOf(r, "maintenance step done")).toMatchObject({
        step: "lapseUnpaid",
        count: 1,
        durationMs: expect.any(Number),
      });
      expect(await statusOf(overdue)).toBe("lapsed");
      expect(await statusOf(recent)).toBe("submitted");
      expect(await counterExists("stale-1")).toBe(false);
      expect(await lockHolders()).toBe(0);
      expectNoSecrets(r);
    });

    it("skips (exit 0, no changes) while another run holds the lock, then the held run completes", async () => {
      const overdue = await apply(hoursAgo(72));
      const unblock = await blockPrune();
      const first = start({ DATABASE_URL: runtimeUrl! });
      await until(async () => (await lockHolders()) === 1);
      // The running job's connections are named, so it can be seen.
      const named = await migrator.query(
        "select count(*)::int n from pg_stat_activity where application_name = 'huzali-maintenance'",
      );
      expect(named.rows[0].n).toBeGreaterThanOrEqual(1);

      const second = await run();
      expect(second.code, second.out).toBe(0);
      expectRunFraming(second, 0);
      expect(second.logs.map((l) => l.msg)).toEqual([
        "maintenance started",
        "maintenance skipped: another run holds the lock",
        "maintenance exiting",
      ]);

      await unblock();
      const firstResult = await first.done;
      expect(firstResult.code, firstResult.out).toBe(0);
      expect(await statusOf(overdue)).toBe("lapsed");
      expect(await lockHolders()).toBe(0);
    });

    it("recovers from a crash: a killed run's lock is released and the next run completes", async () => {
      const unblock = await blockPrune();
      const doomed = start({ DATABASE_URL: runtimeUrl! });
      await until(async () => (await lockHolders()) === 1);
      doomed.child.kill("SIGKILL");
      const killed = await doomed.done;
      expect(killed.signal).toBe("SIGKILL");
      await until(async () => (await lockHolders()) === 0);
      await unblock();

      const next = await run();
      expect(next.code, next.out).toBe(0);
      expect(summaryOf(next)).toMatchObject({ msg: "maintenance complete" });
    });

    it("times out: logs the stuck step, exits 1 and releases the lock", async () => {
      const unblock = await blockPrune();
      try {
        const started = Date.now();
        const r = await run({ MAINTENANCE_TIMEOUT_SECONDS: "2" });
        expect(r.code, r.out).toBe(1);
        expect(Date.now() - started).toBeLessThan(15_000);
        expect(r.logs).toContainEqual(
          expect.objectContaining({
            level: "error",
            msg: "maintenance timed out",
            timeoutSeconds: 2,
            step: "pruneRateLimits",
          }),
        );
        expectRunFraming(r, 1);
        await until(async () => (await lockHolders()) === 0);
        expectNoSecrets(r);
      } finally {
        await unblock();
      }
    });

    it("keeps running the other steps when one fails, and exits 1", async () => {
      const overdue = await apply(hoursAgo(72));
      await staleCounter("stale-2");
      await migrator.query("revoke delete on rate_limit_buckets from huzali_runtime");
      try {
        const r = await run();
        expect(r.code, r.out).toBe(1);
        expect(r.logs).toContainEqual(
          expect.objectContaining({
            level: "error",
            msg: "maintenance step failed",
            step: "pruneRateLimits",
            durationMs: expect.any(Number),
            error: { type: "DrizzleQueryError", code: "42501" },
          }),
        );
        expectRunFraming(r, 1);
        expect(summaryOf(r)).toMatchObject({
          level: "error",
          msg: "maintenance finished with failures",
          steps: { lapseUnpaid: 1, pruneRateLimits: "failed", redactClosed: 0 },
        });
        expect(await statusOf(overdue)).toBe("lapsed");
        expect(await counterExists("stale-2")).toBe(true);
        expect(await lockHolders()).toBe(0);
        expectNoSecrets(r);
      } finally {
        await migrator.query("grant delete on rate_limit_buckets to huzali_runtime");
      }
    });

    it("refuses a pooled connection before connecting, naming only the variable", async () => {
      const pooled = new URL(runtimeUrl!);
      pooled.hostname = "ep-example-pooler.c-1.eu-central-1.aws.neon.tech";
      const r = await run({ DATABASE_URL: pooled.toString() });
      expect(r.code).toBe(1);
      expectRunFraming(r, 1);
      const refused = lineOf(r, "maintenance not started: invalid configuration");
      expect(refused).toMatchObject({ level: "error" });
      expect(String(refused!.problems)).toContain("DATABASE_URL");
      expectNoSecrets(r);
    });

    it("exits 1 on a refused sign-in without printing the connection string", async () => {
      const wrong = new URL(runtimeUrl!);
      wrong.password = "not-the-password";
      const r = await run({ DATABASE_URL: wrong.toString() });
      expect(r.code).toBe(1);
      expectRunFraming(r, 1);
      expect(lineOf(r, "maintenance failed")).toMatchObject({
        level: "error",
        error: { code: "28P01" },
      });
      expect(r.out).not.toContain("not-the-password");
      expectNoSecrets(r);
    });

    it("needs no extra privileges: huzali_runtime is unchanged and cannot alter the schema", async () => {
      const roles = (
        await migrator.query(
          "select rolsuper, rolcreatedb, rolcreaterole, rolbypassrls from pg_roles where rolname = 'huzali_runtime'",
        )
      ).rows[0];
      expect(roles).toEqual({
        rolsuper: false,
        rolcreatedb: false,
        rolcreaterole: false,
        rolbypassrls: false,
      });
      const owned = await migrator.query(
        "select count(*)::int n from pg_tables where tableowner = 'huzali_runtime'",
      );
      expect(owned.rows[0].n).toBe(0);
    });
  },
);
