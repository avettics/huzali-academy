import { readFileSync, writeFileSync } from "node:fs";

import { buildApp } from "@/app";
import { loadConfig } from "@/config/env";

/*
 * Writes openapi.json, the contract the frontends generate their typed
 * clients from. Needs no database or credentials: the app is built with
 * placeholders and never listens or queries.
 *
 *   npm run openapi          write openapi.json
 *   npm run openapi:check    fail if openapi.json is not what the code generates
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
const text = `${JSON.stringify(document, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync("openapi.json", "utf8") !== text) {
    console.error("openapi.json is out of date. Run `npm run openapi` and review the change.");
    process.exit(1);
  }
} else {
  writeFileSync("openapi.json", text);
}
const operations = Object.values(document.paths ?? {}).reduce(
  (n, ops) => n + Object.keys(ops ?? {}).length,
  0,
);
console.log(
  `openapi.json: ${Object.keys(document.paths ?? {}).length} paths, ${operations} operations`,
);
await app.close();
