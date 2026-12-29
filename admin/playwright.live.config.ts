import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { defineConfig, devices } from "@playwright/test";

/*
 * Nothing simulated: Clerk's DEVELOPMENT instance, a running admin app and
 * the API behind it (local or staging, never production), signed in to with
 * test accounts from .env.e2e.local or the environment. It reads only.
 * Missing settings stop the run with an error; nothing is skipped.
 */
const file = ".env.e2e.local";
if (existsSync(file)) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) process.env[key] ??= value;
}
const missing = [
  "E2E_BASE_URL",
  ...["CLERK", "LIMITED", "NOACCESS"].flatMap((n) => [`E2E_${n}_EMAIL`, `E2E_${n}_PASSWORD`]),
].filter((name) => !process.env[name]);
if (missing.length) throw new Error(`The live tests can't run without: ${missing.join(", ")} (see README.md).`);
if (/(^|\.)huzali\.(com|academy)$/.test(new URL(process.env.E2E_BASE_URL!).hostname)) {
  throw new Error("The live tests never run against production.");
}

export default defineConfig({
  testDir: "tests/e2e/live",
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    channel: "chrome",
    trace: "off",
    baseURL: process.env.E2E_BASE_URL,
    // To test a local build under the staging address: E2E_CHROME_ARGS="--host-resolver-rules=…"
    launchOptions: { args: process.env.E2E_CHROME_ARGS?.split(";") ?? [] },
  },
});
