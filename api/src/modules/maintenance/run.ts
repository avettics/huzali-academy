import pg from "pg";

import type { Database } from "@/database/types";
import { redactClosedApplications } from "@/modules/admissions/retention";
import { lapseUnpaidApplications, verifyDueAttempts } from "@/modules/payments/online";
import type { PaystackClient } from "@/modules/payments/paystack";
import { processPendingEvents } from "@/modules/payments/webhooks";
import { pruneRateLimitBuckets } from "@/shared/rate-limit";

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
 * - Logs carry step names, counts and error codes only: never a connection
 *   string, query parameters or applicant data.
 */

/* Arbitrary constant naming "the Huzali maintenance run" in pg_locks. */
export const MAINTENANCE_LOCK_KEY = "4812031501";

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
export async function acquireRunLock(url: string): Promise<RunLock | null> {
  let alive = true;
  let released = false;
  const client = new pg.Client({
    connectionString: url,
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

export function maintenanceSteps(db: Database, paystack: PaystackClient | null): MaintenanceStep[] {
  const paymentsOff = "online payment is not configured";
  return [
    paystack
      ? { name: "paystackEvents", run: () => processPendingEvents(db, paystack) }
      : { name: "paystackEvents", skip: paymentsOff },
    paystack
      ? { name: "paymentChecks", run: () => verifyDueAttempts(db, paystack) }
      : { name: "paymentChecks", skip: paymentsOff },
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

export type StepResult =
  | { step: string; status: "ok"; count: number | null }
  | { step: string; status: "skipped"; reason: string }
  | { step: string; status: "failed"; error: SafeError }
  | { step: string; status: "not_run" };

export async function runMaintenance(options: {
  steps: MaintenanceStep[];
  lock: RunLock;
  log: Logger;
  onStep?: (name: string) => void;
}): Promise<{ ok: boolean; results: StepResult[] }> {
  const results: StepResult[] = [];
  let ok = true;
  let lockLost = false;
  for (const step of options.steps) {
    if (lockLost) {
      results.push({ step: step.name, status: "not_run" });
      continue;
    }
    if (!(await options.lock.check())) {
      lockLost = true;
      ok = false;
      options.log({
        level: "error",
        msg: "run lock lost; remaining steps not run",
        step: step.name,
      });
      results.push({ step: step.name, status: "not_run" });
      continue;
    }
    if ("skip" in step) {
      results.push({ step: step.name, status: "skipped", reason: step.skip });
      continue;
    }
    options.onStep?.(step.name);
    try {
      results.push({ step: step.name, status: "ok", count: await step.run() });
    } catch (error) {
      ok = false;
      const safe = safeError(error);
      options.log({ level: "error", msg: "maintenance step failed", step: step.name, error: safe });
      results.push({ step: step.name, status: "failed", error: safe });
    }
  }
  options.log({
    level: ok ? "info" : "error",
    msg: ok ? "maintenance complete" : "maintenance finished with failures",
    steps: Object.fromEntries(
      results.map((r) => [
        r.step,
        r.status === "ok" ? (r.count ?? "done") : r.status === "failed" ? "failed" : r.status,
      ]),
    ),
  });
  return { ok, results };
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

export type SafeError = {
  type: string;
  code?: string;
  constraint?: string;
  table?: string;
  message?: string;
};

const SQLSTATE = /^[0-9A-Z]{5}$/;

/*
 * What may be logged about an error. Database errors: the SQLSTATE and the
 * names of the table and constraint, never the message or detail (they can
 * quote row values), and never a Drizzle "Failed query" message (it lists
 * the query parameters). Other errors: the message with connection
 * strings, email addresses and long numbers removed.
 */
export function safeError(error: unknown): SafeError {
  const chain: unknown[] = [];
  for (let e: unknown = error; e && chain.length < 5; e = (e as { cause?: unknown }).cause) {
    chain.push(e);
  }
  const top = chain[0];
  const type =
    top instanceof Error
      ? top.constructor?.name && top.constructor.name !== "Error"
        ? top.constructor.name
        : top.name || "Error"
      : typeof top;
  const database = chain.find(
    (e) =>
      typeof (e as { code?: unknown })?.code === "string" &&
      SQLSTATE.test((e as { code: string }).code),
  ) as { code: string; constraint?: string; table?: string } | undefined;
  if (database) {
    return {
      type,
      code: database.code,
      ...(database.constraint ? { constraint: database.constraint } : {}),
      ...(database.table ? { table: database.table } : {}),
    };
  }
  // A failed query (Drizzle's error does not set its name): its message lists
  // the parameters, so nothing from it is logged.
  if (
    chain.some(
      (e) =>
        (typeof e === "object" && e !== null && ("params" in e || "query" in e)) ||
        (e instanceof Error && /failed query|params:/i.test(e.message)),
    )
  ) {
    return { type };
  }
  const code = (top as { code?: unknown })?.code;
  const message = top instanceof Error ? redact(top.message) : undefined;
  return { type, ...(typeof code === "string" ? { code } : {}), ...(message ? { message } : {}) };
}

function redact(text: string) {
  return text
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"']+/gi, "<url>")
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, "<email>")
    .replace(/\+?\d[\d\s-]{6,}\d/g, "<number>")
    .slice(0, 200);
}
