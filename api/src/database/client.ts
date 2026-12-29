import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as schema from "./schema";
import type { Database } from "./types";

/*
 * The operational PostgreSQL connection (Neon in production). node-postgres
 * over TCP is used rather than Neon's HTTP driver because the services rely
 * on interactive transactions and row locks. On Neon, use the pooled
 * connection string (host contains "-pooler") with sslmode=verify-full
 * (certificate chain and host name checked against Node's CA store).
 *
 * The caller owns the lifecycle: the server creates one at start-up and
 * calls close() on shutdown, so no connection outlives the process.
 */
export type DatabaseHandle = {
  db: Database;
  /* Cheap round trip for readiness checks. */
  ping(): Promise<void>;
  close(): Promise<void>;
};

export function createDatabase(options: {
  url: string;
  maxConnections?: number;
  /* Server-side limit per statement (scheduled jobs); unset: no limit. */
  statementTimeoutMs?: number;
  /*
   * Shown as application_name in pg_stat_activity (scheduled jobs on direct
   * connections; a transaction pooler may not pass it on).
   */
  applicationName?: string;
  /* Told when an idle connection is lost; the pool replaces it by itself. */
  onConnectionLost?: (error: Error) => void;
}): DatabaseHandle {
  const pool = new Pool({
    connectionString: options.url,
    max: options.maxConnections ?? 10,
    // Not the `statement_timeout` option: Neon accepts that and ignores it.
    // Needs a direct connection, which scheduled jobs have.
    ...(options.statementTimeoutMs
      ? { options: `-c statement_timeout=${options.statementTimeoutMs}` }
      : {}),
    ...(options.applicationName ? { application_name: options.applicationName } : {}),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // TCP keep-alive, so a connection silently dropped on the network path
    // is detected by the OS instead of stalling the next query on it.
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    // SCRAM-SHA-256-PLUS when the server offers it (Neon does): binds the
    // password exchange to the TLS session. node-postgres ignores the
    // channel_binding URL parameter, so it is enabled here.
    enableChannelBinding: true,
  });
  // An idle client losing its connection (Neon scaling to zero, say) must
  // not crash the process; the pool replaces it on next use.
  pool.on("error", (error) => options.onConnectionLost?.(error));
  // The pool listens only while a client is idle. One in use (a transaction
  // between two statements) would raise its lost connection as an uncaught
  // exception and stop the process; its next query reports the loss instead.
  pool.on("connect", (client) => client.on("error", () => {}));
  const db = drizzle(pool, { schema }) as unknown as Database;
  let closed = false;
  return {
    db,
    async ping() {
      await db.execute(sql`select 1`);
    },
    async close() {
      if (closed) return;
      closed = true;
      await pool.end();
    },
  };
}
