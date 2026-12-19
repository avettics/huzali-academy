/*
 * Scheduled maintenance, run by the hosting platform's scheduler (hourly
 * while online payment is off, every 10 minutes once it is live):
 *   1. retries stored Paystack webhooks            (skipped without a key)
 *   2. verifies payments still in progress         (skipped without a key)
 *   3. lapses applications whose payment window ended unpaid (never while
 *      a payment is unresolved)
 *   4. prunes rate-limit counters older than a day
 *   5. redacts closed applications past the retention period (nothing until
 *      an administrator sets that setting)
 *
 * One run at a time (a PostgreSQL advisory lock on a direct connection);
 * each step runs even if another fails; an 8-minute watchdog ends a stuck
 * run. Exit 0: completed, or skipped because another run holds the lock.
 * Exit 1: invalid configuration, no database, a failed step, a lost lock or
 * a timeout. See src/modules/maintenance/run.ts.
 *
 *   npm run maintenance          (development, reads .env)
 *   node dist/maintenance.js     (production build)
 */
import { loadMaintenanceConfig, type MaintenanceConfig } from "@/config/env";
import { createDatabase, type DatabaseHandle } from "@/database/client";
import {
  acquireRunLock,
  jsonLogger as log,
  maintenanceSteps,
  runMaintenance,
  safeError,
  startWatchdog,
  type RunLock,
} from "@/modules/maintenance/run";
import { createPaystackClient } from "@/modules/payments/paystack";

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
  process.exit(1);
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
  const forced = setTimeout(() => process.exit(1), 5_000);
  void cleanUp().finally(() => {
    clearTimeout(forced);
    process.exit(1);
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
    });
    const paystack = config.paystack ? createPaystackClient(config.paystack) : null;
    const { ok } = await runMaintenance({
      steps: maintenanceSteps(database.db, paystack),
      lock,
      log,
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
process.exit(exitCode);
