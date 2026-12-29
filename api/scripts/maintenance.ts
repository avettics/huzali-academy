/*
 * Scheduled maintenance, run by the hosting platform's scheduler (hourly
 * while online payment is off, every 10 minutes once it is live):
 *   1. retries stored Paystack webhooks            (skipped without a key)
 *   2. verifies payments still in progress         (skipped without a key)
 *   3. reconciles refunds with Paystack            (skipped without a key)
 *   4. reconciles disputes with Paystack           (skipped without a key)
 *   5. lapses applications whose payment window ended unpaid (never while
 *      a payment is unresolved)
 *   6. prunes rate-limit counters older than a day
 *   7. redacts closed applications past the retention period (nothing until
 *      an administrator sets that setting)
 *
 * One run at a time (a PostgreSQL advisory lock on a direct connection);
 * each step runs even if another fails, and within a step each record is
 * handled even if another fails; an 8-minute watchdog ends a stuck
 * run. Exit 0: completed, or skipped because another run holds the lock.
 * Exit 1: invalid configuration, no database, a failed step or record (the
 * summary line's outcome is "partial" or "failed"), a lost lock or a timeout. Every log line carries the run id; the last line states the
 * exit code. See src/modules/maintenance/run.ts.
 *
 *   npm run maintenance          (development, reads .env)
 *   node dist/maintenance.js     (production build)
 */
import { randomUUID } from "node:crypto";

import { loadMaintenanceConfig, type MaintenanceConfig } from "@/config/env";
import { createDatabase, type DatabaseHandle } from "@/database/client";
import {
  acquireRunLock,
  jsonLogger,
  MAINTENANCE_APPLICATION_NAME,
  maintenanceSteps,
  runMaintenance,
  safeError,
  startWatchdog,
  type LogEntry,
  type RunLock,
} from "@/modules/maintenance/run";
import { createPaystackVerifier } from "@/modules/payments/paystack";

/* Identifies this run's log lines (the platform's deployment id is added when known). */
const run = randomUUID();
const log = (entry: LogEntry) => jsonLogger({ ...entry, run });
function exit(code: number): never {
  log({ level: code === 0 ? "info" : "error", msg: "maintenance exiting", exitCode: code });
  process.exit(code);
}

log({
  level: "info",
  msg: "maintenance started",
  startedAt: new Date().toISOString(),
  ...(process.env.RAILWAY_DEPLOYMENT_ID ? { deployment: process.env.RAILWAY_DEPLOYMENT_ID } : {}),
});

let config: MaintenanceConfig;
try {
  config = loadMaintenanceConfig();
} catch (error) {
  // The message names variables only, never their values.
  log({
    level: "error",
    msg: "maintenance not started: invalid configuration",
    problems: error instanceof Error ? error.message : "unknown",
  });
  exit(1);
}

let lock: RunLock | null = null;
let database: DatabaseHandle | null = null;
let currentStep = "starting";

async function cleanUp() {
  await Promise.allSettled([lock?.release(), database?.close()]);
}

const watchdog = startWatchdog(config.timeoutMs, () => {
  log({
    level: "error",
    msg: "maintenance timed out",
    timeoutSeconds: config.timeoutMs / 1000,
    step: currentStep,
  });
  // Close what can be closed in 5 s, then exit; the lock goes with the connection.
  const forced = setTimeout(() => exit(1), 5_000);
  void cleanUp().finally(() => {
    clearTimeout(forced);
    exit(1);
  });
});

let exitCode = 0;
try {
  lock = await acquireRunLock(config.databaseUrl);
  if (!lock) {
    log({ level: "info", msg: "maintenance skipped: another run holds the lock" });
  } else {
    // A statement blocked for 2 minutes fails its step instead of the run.
    database = createDatabase({
      url: config.databaseUrl,
      maxConnections: 2,
      statementTimeoutMs: 120_000,
      applicationName: MAINTENANCE_APPLICATION_NAME,
    });
    // Read-only: maintenance verifies and reconciles; it cannot start a checkout.
    const paystack = config.paystack ? createPaystackVerifier(config.paystack) : null;
    const { ok } = await runMaintenance({
      steps: maintenanceSteps(database.db, paystack),
      lock,
      log: jsonLogger,
      runId: run,
      onStep: (name) => {
        currentStep = name;
      },
    });
    if (!ok) exitCode = 1;
  }
} catch (error) {
  log({ level: "error", msg: "maintenance failed", step: currentStep, error: safeError(error) });
  exitCode = 1;
} finally {
  watchdog.cancel();
  await cleanUp();
}
// Exit explicitly so an idle HTTP keep-alive socket cannot hold the run open.
exit(exitCode);
