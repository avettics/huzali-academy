import { defineConfig, devices } from "@playwright/test";

/*
 * End-to-end checks against real production builds, one per Clerk
 * configuration. None uses a real Clerk instance:
 *
 *   no-keys       no Clerk keys: every route shows "Sign-in isn't available".
 *   fixture-key   a development-format key for clerk.huzali.invalid (a
 *                 reserved name that never resolves): protected routes
 *                 redirect before rendering anything.
 *   live-key      a pk_live_ key on localhost: refused.
 *
 * Signed-in flows need the Clerk development instance and a running API;
 * they are in tests/e2e/authenticated.spec.ts and skip without
 * E2E_CLERK_* credentials.
 */
const FIXTURE_PK = "pk_test_Y2xlcmsuaHV6YWxpLmludmFsaWQk";
const FIXTURE_LIVE_PK = "pk_live_Y2xlcmsuaHV6YWxpLmludmFsaWQk";

const common = {
  NEXT_PUBLIC_SITE_URL: "http://localhost:3001",
  NEXT_PUBLIC_API_URL: "http://127.0.0.1:9",
  NEXT_PUBLIC_CLERK_SIGN_IN_URL: "/sign-in",
  NEXT_PUBLIC_CLERK_SIGN_UP_URL: "/sign-up",
  NEXT_TELEMETRY_DISABLED: "1",
};

function server(name: string, port: number, env: Record<string, string>) {
  const dist = `.next-e2e-${name}`;
  return {
    command: `npx next build && npx next start --port ${port}`,
    url: `http://localhost:${port}/sign-in`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: { ...common, ...env, NEXT_DIST_DIR: dist },
    stdout: "ignore" as const,
    stderr: "pipe" as const,
  };
}

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], channel: "chrome", trace: "off" },
  projects: [
    { name: "no-keys", use: { baseURL: "http://localhost:3101" }, testMatch: /no-keys\.spec\.ts/ },
    { name: "fixture-key", use: { baseURL: "http://localhost:3102" }, testMatch: /fixture-key\.spec\.ts/ },
    { name: "live-key", use: { baseURL: "http://localhost:3103" }, testMatch: /live-key\.spec\.ts/ },
    {
      name: "authenticated",
      use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3001" },
      testMatch: /authenticated\.spec\.ts/,
    },
  ],
  webServer: [
    server("no-keys", 3101, { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "", CLERK_SECRET_KEY: "" }),
    server("fixture-key", 3102, {
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: FIXTURE_PK,
      CLERK_SECRET_KEY: "sk_test_fixture_not_a_real_key",
    }),
    server("live-key", 3103, {
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: FIXTURE_LIVE_PK,
      CLERK_SECRET_KEY: "sk_live_fixture_not_a_real_key",
    }),
  ],
});
