import type { FastifyInstance } from "fastify";

import type { DatabaseHandle } from "@/database/client";
import { AppError } from "@/shared/errors";
import { loggableError } from "@/shared/safe-error";

/*
 * Liveness (/health: the process is serving) and readiness (/ready: it can
 * also reach the database). Neither reveals versions, hosts or error causes.
 */
export function healthRoutes(
  app: FastifyInstance,
  database: Pick<DatabaseHandle, "ping">,
  readyTimeoutMs = 3000,
) {
  const ok = {
    type: "object",
    properties: {
      data: { type: "object", properties: { status: { type: "string", const: "ok" } } },
    },
  };
  app.get(
    "/health",
    { logLevel: "warn", schema: { tags: ["Health"], summary: "Liveness", response: { 200: ok } } },
    async () => ({ data: { status: "ok" } }),
  );
  app.get(
    "/ready",
    {
      logLevel: "warn",
      schema: {
        tags: ["Health"],
        summary: "Readiness: the database is reachable",
        response: { 200: ok },
      },
    },
    async (request) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          database.ping(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("readiness check timed out")),
              readyTimeoutMs,
            );
          }),
        ]);
      } catch (error) {
        request.log.warn({ error: loggableError(error) }, "not ready");
        throw new AppError("unavailable", "Not ready.");
      } finally {
        clearTimeout(timer);
      }
      return { data: { status: "ok" } };
    },
  );
}
