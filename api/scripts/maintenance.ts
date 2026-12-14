/*
 * Scheduled maintenance, run by the hosting platform's scheduler (every
 * 10 minutes is suitable): retries stored Paystack webhooks, verifies
 * payments still in progress, lapses applications whose payment window
 * ended unpaid (never while a payment is unresolved), prunes expired
 * rate-limit counters, and redacts closed applications past the retention
 * period. Every step is idempotent and row-locked, so an overlapping run
 * changes nothing twice. Redaction does nothing until an
 * administrator sets the retention setting, so no data is removed without
 * an approved policy.
 *
 *   npm run maintenance          (development, reads .env)
 *   node dist/maintenance.js     (production build)
 */
import { loadConfig } from "@/config/env";
import { createDatabase } from "@/database/client";
import { redactClosedApplications } from "@/modules/admissions/retention";
import { pruneRateLimitBuckets } from "@/shared/rate-limit";
import { lapseUnpaidApplications, verifyDueAttempts } from "@/modules/payments/online";
import { createPaystackClient } from "@/modules/payments/paystack";
import { processPendingEvents } from "@/modules/payments/webhooks";

const config = loadConfig();
const database = createDatabase({ url: config.databaseUrl, maxConnections: 2 });
const paystack = config.paystack ? createPaystackClient(config.paystack) : null;
try {
  const events = paystack ? await processPendingEvents(database.db, paystack) : 0;
  const verified = paystack ? await verifyDueAttempts(database.db, paystack) : 0;
  const lapsed = await lapseUnpaidApplications(database.db, paystack);
  await pruneRateLimitBuckets(database.db);
  const { redacted } = await redactClosedApplications(database.db);
  console.log(
    JSON.stringify({
      level: "info",
      msg: "maintenance complete",
      events,
      verified,
      lapsed,
      redacted,
    }),
  );
} catch (error) {
  console.error(
    JSON.stringify({ level: "error", msg: "maintenance failed", error: String(error) }),
  );
  process.exitCode = 1;
} finally {
  await database.close();
}
