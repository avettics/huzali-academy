import { PaystackError } from "@/modules/payments/paystack";

/*
 * Works through a batch so that one bad record cannot stop the others.
 *
 * - A record that fails is reported and left for a later run. `defer` moves
 *   it back in its queue, so records that keep failing neither hold up the
 *   rest nor are tried on every run.
 * - When the cause is not the record (the database is gone, or Paystack
 *   failed for several records in a row) the batch stops at once with that
 *   error: going on would only fail every record, slowly.
 */

/* Told about each failed record: its id and the error (log it with safeError). */
export type OnRecordFailure = (failure: { record: string; error: unknown }) => void;

/* Without a listener a failure is thrown, never silently dropped. */
export const throwFailure: OnRecordFailure = ({ error }) => {
  throw error;
};

/* Paystack failing this many records in a row means Paystack is down, or refuses our key. */
const PROVIDER_FAILURE_LIMIT = 3;

const NETWORK_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "EHOSTUNREACH",
]);

/* Whether the database itself is unavailable, rather than one query refused. */
export function databaseUnavailable(error: unknown) {
  for (let e = error, i = 0; e && i < 5; e = (e as { cause?: unknown }).cause, i++) {
    if (e instanceof PaystackError) return false;
    const code = (e as { code?: unknown }).code;
    // 08 connection, 28 login refused, 53 resources, 57P shutdown or terminated,
    // 25006 read-only, 3D000 no such database.
    if (
      typeof code === "string" &&
      (/^(08|28|53)...$|^57P..$|^25006$|^3D000$/.test(code) || NETWORK_CODES.has(code))
    )
      return true;
    // node-postgres reports these without a code.
    if (
      e instanceof Error &&
      /^(Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error)/.test(
        e.message,
      )
    )
      return true;
  }
  return false;
}

/* Returns how many records succeeded. */
export async function eachRecord<T>(
  records: readonly T[],
  options: {
    id: (record: T) => string;
    work: (record: T) => Promise<unknown>;
    defer?: (record: T) => Promise<unknown>;
    onFailure: OnRecordFailure;
  },
) {
  let done = 0;
  let providerFailures = 0;
  for (const record of records) {
    try {
      await options.work(record);
      done++;
      providerFailures = 0;
    } catch (error) {
      if (databaseUnavailable(error)) throw error;
      options.onFailure({ record: options.id(record), error });
      try {
        await options.defer?.(record);
      } catch (deferError) {
        // The record keeps its place and is tried again next run.
        if (databaseUnavailable(deferError)) throw deferError;
      }
      if (error instanceof PaystackError) {
        if (++providerFailures >= PROVIDER_FAILURE_LIMIT) throw error;
      } else {
        providerFailures = 0;
      }
    }
  }
  return done;
}
