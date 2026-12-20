import { buildApp } from "@/app";
import { loadConfig } from "@/config/env";
import { createDatabase } from "@/database/client";
import { loggableError } from "@/shared/safe-error";

const SHUTDOWN_GRACE_MS = 10_000;

async function main() {
  const config = loadConfig();
  const database = createDatabase({
    url: config.databaseUrl,
    maxConnections: config.databasePoolMax,
  });
  const app = await buildApp({ config, database });

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, "shutting down");
    // Stop accepting connections, finish in-flight requests, close the pool.
    const force = setTimeout(() => {
      app.log.error("shutdown timed out; exiting");
      process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    force.unref();
    app.close().then(
      () => process.exit(0),
      (error) => {
        app.log.error({ error: loggableError(error) }, "shutdown failed");
        process.exit(1);
      },
    );
  };
  process.once("SIGTERM", () => stop("SIGTERM"));
  process.once("SIGINT", () => stop("SIGINT"));

  if (!config.clerk) app.log.warn("Clerk is not configured: /v1/admin will answer 503.");
  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  // Configuration errors name variables only; never print the environment.
  console.error(error instanceof Error ? error.message : "Start-up failed.");
  process.exit(1);
});
