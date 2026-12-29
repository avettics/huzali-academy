import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "@/app";
import { loadConfig } from "@/config/env";

type Operation = {
  security?: unknown[];
  responses: Record<string, unknown>;
  "x-required-permission"?: string | null;
};

/* The committed contract that the Academy and Admin types are generated from. */
describe("OpenAPI contract", () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  const committed = JSON.parse(readFileSync("openapi.json", "utf8")) as {
    paths: Record<string, Record<string, Operation>>;
  };

  beforeAll(async () => {
    app = await buildApp({
      config: loadConfig({
        DATABASE_URL: "postgres://placeholder/none",
        RATE_LIMIT_SECRET: "openapi-generation-placeholder-secret",
        API_URL: "https://api.huzali.com",
        LOG_LEVEL: "silent",
      }),
      database: { db: null as never, ping: async () => {}, close: async () => {} },
      identity: null,
      verifyToken: null,
      logger: false,
    });
    await app.ready();
  });
  afterAll(() => app.close());

  it("openapi.json is exactly what the code generates (run `npm run openapi`)", () => {
    expect(JSON.parse(JSON.stringify(app.swagger()))).toEqual(committed);
  });

  it("every admin operation needs a session and names its permission", () => {
    for (const [path, operations] of Object.entries(committed.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        const where = `${method} ${path}`;
        if (path.startsWith("/v1/admin")) {
          expect(operation.security, where).toEqual([{ clerkSession: [] }]);
          expect(operation, where).toHaveProperty("x-required-permission");
        } else if (path.startsWith("/v1/public")) {
          expect(operation.security, where).toEqual([]);
        }
        if (path.startsWith("/v1/")) {
          expect(Object.keys(operation.responses), where).toEqual(
            expect.arrayContaining(["4XX", "5XX"]),
          );
        }
      }
    }
  });
});
