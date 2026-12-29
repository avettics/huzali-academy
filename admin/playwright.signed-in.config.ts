import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { defineConfig, devices } from "@playwright/test";

/*
 * The signed-in dashboard, end to end:
 *
 *   real        the Clerk DEVELOPMENT instance (sign-in, sessions, sign-out),
 *               a production build of this app, three browser engines
 *   simulated   the Huzali API (tests/e2e/stub): synthetic records, but the
 *               same permission checks per request as the contract states
 *
 * Needs the development Clerk keys (.env.local) and the test accounts
 * (.env.e2e.local, or the environment). Missing ones stop the run with an
 * error: nothing here is ever skipped.
 */
for (const file of [".env.local", ".env.e2e.local"]) {
  if (!existsSync(file)) continue;
  for (const [key, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) process.env[key] ??= value;
}

const missing = [
  "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  "CLERK_SECRET_KEY",
  "E2E_CLERK_EMAIL",
  "E2E_CLERK_PASSWORD",
  "E2E_LIMITED_EMAIL",
  "E2E_LIMITED_PASSWORD",
].filter((name) => !process.env[name]);
if (missing.length) throw new Error(`The signed-in tests can't run without: ${missing.join(", ")} (see README.md).`);
if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY!.startsWith("pk_test_")) {
  throw new Error("The signed-in tests use the Clerk development instance only: expected a pk_test_ key.");
}

const DIST = ".next-e2e-signed-in";
const CERTIFICATE = ".next-e2e-certificate";
const APP = { http: 3104, https: 3144 };
const API = { http: 4101, https: 4144 };
/* The stand-in API as the tests reach it; the app uses HTTPS. */
export const API_URL = `http://127.0.0.1:${API.http}`;
const env = {
  NEXT_PUBLIC_API_URL: `https://localhost:${API.https}`,
  // A name with a dot, as in production: on bare "localhost" WebKit drops one of Clerk's cookies.
  NEXT_PUBLIC_SITE_URL: `https://admin.localhost:${APP.https}`,
  NEXT_DIST_DIR: DIST,
  NEXT_TELEMETRY_DISABLED: "1",
  // The app's server calls the API over HTTPS too.
  NODE_EXTRA_CA_CERTS: `${CERTIFICATE}/cert.pem`,
};

/* A throwaway certificate for localhost, made on this machine and trusted by these tests only. */
if (!existsSync(`${CERTIFICATE}/cert.pem`)) {
  mkdirSync(CERTIFICATE, { recursive: true });
  const names = ["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,DNS:admin.localhost"];
  const files = ["-keyout", `${CERTIFICATE}/key.pem`, "-out", `${CERTIFICATE}/cert.pem`];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "825", ...names, ...files], {
    stdio: "ignore",
  });
}

/* Set to reuse the last build while writing tests. Never for a final run. */
const build = process.env.E2E_REUSE_BUILD ? "" : "npx next build && ";

export default defineConfig({
  testDir: "tests/e2e/signed-in",
  fullyParallel: false,
  // Every worker signs in with Clerk once, then keeps its session.
  workers: 2,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: { baseURL: env.NEXT_PUBLIC_SITE_URL, ignoreHTTPSErrors: true, trace: "off" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: [
    {
      command: `node tests/e2e/signed-in/https.ts ${CERTIFICATE} ${APP.https}:${APP.http} ${API.https}:${API.http}`,
      port: API.https,
      reuseExistingServer: Boolean(process.env.E2E_REUSE_BUILD),
    },
    {
      command: "node tests/e2e/stub/server.ts",
      url: `${API_URL}/health`,
      env: { STUB_API_PORT: String(API.http) },
      reuseExistingServer: Boolean(process.env.E2E_REUSE_BUILD),
    },
    {
      command: `${build}npx next start --port ${APP.http}`,
      url: `http://localhost:${APP.http}/sign-in`,
      env,
      timeout: 300_000,
      reuseExistingServer: Boolean(process.env.E2E_REUSE_BUILD),
      stdout: "ignore",
    },
  ],
});
