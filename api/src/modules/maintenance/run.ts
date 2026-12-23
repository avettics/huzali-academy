import pg from "pg";

import type { Database } from "@/database/types";
import { redactClosedApplications } from "@/modules/admissions/retention";
import { lapseUnpaidApplications, verifyDueAttempts } from "@/modules/payments/online";
import { reconcileSupportRefunds, verifyDueContributions } from "@/modules/support/contributions";
import type { PaystackVerifier } from "@/modules/payments/paystack";
import { reconcileDisputes, reconcileRefunds } from "@/modules/payments/refunds";
import { processPendingEvents } from "@/modules/payments/webhooks";
import { pruneRateLimitBuckets } from "@/shared/rate-limit";
import { safeError, type SafeError } from "@/shared/safe-error";

export { safeError, type SafeError };

/*
 * Scheduled maintenance: the run lock, the steps, and how failures are
 * reported. scripts/maintenance.ts wires these to the real configuration.
 *
 * - One run at a time: a PostgreSQL session advisory lock, held on its own
 *   direct connection for the whole run. A second run finds it taken and
 *   exits as "skipped". If a run dies, its connection closes and PostgreSQL
 *   releases the lock, so a crash never blocks later runs.
 * - Steps are independent: each runs even if an earlier one failed, and the
 *   run reports failure if any did. Every step keeps its own transactions,
 *   row locks and idempotency, unchanged.
 * - Logs carry a run id, times, step names, counts, durations and error
 *   codes only: never a connection string, query parameters or applicant
 *   data. One line per step, then one summary line, so a log viewer that
 *   truncates long lines still shows each step.
 * - Its database connections are named (application_name) so a run can be
 *   seen in pg_stat_activity.
 */

/* Arbitrary constant naming "the Huzali maintenance run" in pg_locks. */
export const MAINTENANCE_LOCK_KEY = "4812031501";
/* application_name of the run's connections (the lock's and the pool's). */
export const MAINTENANCE_APPLICATION_NAME = "huzali-maintenance";

export type LogEntry = { level: "info" | "warn" | "error"; msg: string } & Record<string, unknown>;
export type Logger = (entry: LogEntry) => void;

export const jsonLogger: Logger = (entry) => {
  const line = JSON.stringify(entry);
  if (entry.level === "error") console.error(line);
  else console.log(line);
};

export type RunLock = {
  /* False once the lock's connection has gone (the lock went with it). */
  check(): Promise<boolean>;
  release(): Promise<void>;
};

/*
 * Takes the run lock, or returns null when another run holds it. The
 * connection must be direct: through a transaction-mode pooler the lock
 * would attach to whichever server connection the pooler picked.
 */
export async function acquireRunLock(
  url: string,
  applicationName = MAINTENANCE_APPLICATION_NAME,
): Promise<RunLock | null> {
  let alive = true;
  let released = false;
  const client = new pg.Client({
    connectionString: url,
    application_name: applicationName,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
    enableChannelBinding: true,
  });
  client.on("error", () => {
    alive = false;
  });
  client.on("end", () => {
    alive = false;
  });
  await client.connect();
  try {
    const { rows } = await client.query<{ ok: boolean }>(
      "select pg_try_advisory_lock($1::bigint) as ok",
      [MAINTENANCE_LOCK_KEY],
    );
    if (!rows[0]?.ok) {
      released = true;
      await client.end();
      return null;
    }
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
  return {
    async check() {
      if (!alive || released) return false;
      try {
        await client.query("select 1");
        return true;
      } catch {
        alive = false;
        return false;
      }
    },
    async release() {
      if (released) return;
      released = true;
      if (alive) {
        await client
          .query("select pg_advisory_unlock($1::bigint)", [MAINTENANCE_LOCK_KEY])
          .catch(() => {});
      }
      await client.end().catch(() => {});
    },
  };
}

export type MaintenanceStep =
  { name: string; run: () => Promise<number | null> } | { name: string; skip: string };

export function maintenanceSteps(
  db: Database,
  paystack: PaystackVerifier | null,
): MaintenanceStep[] {
  const paymentsOff = "online payment is not configured";
  return [
    paystack
      ? { name: "paystackEvents", run: () => processPendingEvents(db, paystack) }
      : { name: "paystackEvents", skip: paymentsOff },
    paystack
      ? { name: "paymentChecks", run: () => verifyDueAttempts(db, paystack) }
      : { name: "paymentChecks", skip: paymentsOff },
    paystack
      ? { name: "refundChecks", run: () => reconcileRefunds(db, paystack) }
      : { name: "refundChecks", skip: paymentsOff },
    paystack
      ? { name: "disputeChecks", run: () => reconcileDisputes(db, paystack) }
      : { name: "disputeChecks", skip: paymentsOff },
    paystack
      ? { name: "supportChecks", run: () => verifyDueContributions(db, paystack) }
      : { name: "supportChecks", skip: paymentsOff },
    paystack
      ? { name: "supportRefundChecks", run: () => reconcileSupportRefunds(db, paystack) }
      : { name: "supportRefundChecks", skip: paymentsOff },
    // Runs without Paystack too: it never lapses an application whose
    // payment is unresolved, and cannot ask Paystack about one meanwhile.
    { name: "lapseUnpaid", run: () => lapseUnpaidApplications(db, paystack) },
    {
      name: "pruneRateLimits",
      run: async () => {
        await pruneRateLimitBuckets(db);
        return null;
      },
    },
    { name: "redactClosed", run: async () => (await redactClosedApplications(db)).redacted },
  ];
}

export type StepResult = { step: string; durationMs?: number } & (
  | { status: "ok"; count: number | null }
  | { status: "skipped"; reason: string }
  | { status: "failed"; error: SafeError }
  | { status: "not_run" }
);

export type RunSummary = {
  ok: boolean;
  results: StepResult[];
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
};

/*
 * Runs the steps in order under the run lock. Logs one line per step and a
 * summary; `run` (a run id) is on every line so one run's lines can be
 * found together.
 */
export async function runMaintenance(options: {
  steps: MaintenanceStep[];
  lock: RunLock;
  log: Logger;
  runId: string;
  onStep?: (name: string) => void;
  now?: () => Date;
}): Promise<RunSummary> {
  const now = options.now ?? (() => new Date());
  const run = options.runId;
  const startedAt = now();
  const results: StepResult[] = [];
  let ok = true;
  let lockLost = false;
  const record = (result: StepResult) => {
    results.push(result);
    const base = { run, step: result.step };
    if (result.status === "ok") {
      options.log({
        level: "info",
        msg: "maintenance step done",
        ...base,
        count: result.count,
        durationMs: result.durationMs,
      });
    } else if (result.status === "skipped") {
      options.log({
        level: "info",
        msg: "maintenance step skipped",
        ...base,
        reason: result.reason,
      });
    } else if (result.status === "failed") {
      options.log({
        level: "error",
        msg: "maintenance step failed",
        ...base,
        durationMs: result.durationMs,
        error: result.error,
      });
    } else {
      options.log({ level: "warn", msg: "maintenance step not run", ...base });
    }
  };
  for (const step of options.steps) {
    if (lockLost) {
      record({ step: step.name, status: "not_run" });
      continue;
    }
    if (!(await options.lock.check())) {
      lockLost = true;
      ok = false;
      options.log({
        level: "error",
        msg: "run lock lost; remaining steps not run",
        run,
        step: step.name,
      });
      record({ step: step.name, status: "not_run" });
      continue;
    }
    if ("skip" in step) {
      record({ step: step.name, status: "skipped", reason: step.skip });
      continue;
    }
    options.onStep?.(step.name);
    const began = now().getTime();
    try {
      const count = await step.run();
      record({ step: step.name, status: "ok", count, durationMs: now().getTime() - began });
    } catch (error) {
      ok = false;
      record({
        step: step.name,
        status: "failed",
        error: safeError(error),
        durationMs: now().getTime() - began,
      });
    }
  }
  const finishedAt = now();
  const durationMs = finishedAt.getTime() - startedAt.getTime();
  options.log({
    level: ok ? "info" : "error",
    msg: ok ? "maintenance complete" : "maintenance finished with failures",
    run,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs,
    steps: Object.fromEntries(
      results.map((r) => [
        r.step,
        r.status === "ok" ? (r.count ?? "done") : r.status === "failed" ? "failed" : r.status,
      ]),
    ),
  });
  return { ok, results, startedAt, finishedAt, durationMs };
}

/*
 * Ends the run if it takes too long: logs, then lets the caller clean up and
 * exit. Cancel it when the run finishes.
 */
export function startWatchdog(timeoutMs: number, onTimeout: () => void) {
  const timer = setTimeout(onTimeout, timeoutMs);
  timer.unref();
  return { cancel: () => clearTimeout(timer) };
}
