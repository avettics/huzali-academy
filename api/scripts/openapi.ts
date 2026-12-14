import { writeFileSync } from "node:fs";

import { buildApp } from "@/app";
import { loadConfig } from "@/config/env";

/*
 * Writes openapi.json, the contract the frontends generate their typed
 * clients from. Needs no database or credentials: the app is built with
 * placeholders and never listens or queries.
 */
const config = loadConfig({
  NODE_ENV: "development",
  DATABASE_URL: "postgres://placeholder/none",
  RATE_LIMIT_SECRET: "openapi-generation-placeholder-secret",
  API_URL: process.env.OPENAPI_SERVER_URL ?? "https://api.huzali.com",
  LOG_LEVEL: "silent",
});
const app = await buildApp({
  config,
  database: { db: null as never, ping: async () => {}, close: async () => {} },
  identity: null,
  verifyToken: null,
  logger: false,
});
await app.ready();
const document = app.swagger();
writeFileSync("openapi.json", `${JSON.stringify(document, null, 2)}\n`);
const operations = Object.values(document.paths ?? {}).reduce(
  (n, ops) => n + Object.keys(ops ?? {}).length,
  0,
);
console.log(
  `openapi.json: ${Object.keys(document.paths ?? {}).length} paths, ${operations} operations`,
);
await app.close();
