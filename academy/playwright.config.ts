import { defineConfig, devices } from "@playwright/test";

import { API_URL } from "./tests/support/api";

/*
 * Browser tests against a real production build (`npm run test:e2e`).
 *
 * The build talks to a simulated API on this computer (tests/support/api.ts),
 * so nothing here can reach a real Huzali API, database or payment.
 */
const PORT = 3100;

export default defineConfig({
  testDir: "tests",
  globalSetup: "./tests/support/api-server.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A test that needs a second try is a problem to fix, not to hide.
  retries: 0,
  workers: 2,
  // Room for a busy computer, where WebKit can need seconds to start a page.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: devices["Desktop Chrome"],
      testIgnore: /server-answers/,
    },
    // axe reads the page's structure and colours, the same in every browser.
    {
      name: "firefox",
      use: devices["Desktop Firefox"],
      testIgnore: /accessibility|server-answers/,
    },
    {
      name: "webkit",
      use: devices["Desktop Safari"],
      testIgnore: /accessibility|server-answers/,
    },
    // Changes what the site's server is told, so it runs last and alone.
    {
      name: "server-answers",
      use: devices["Desktop Chrome"],
      testMatch: /server-answers/,
      fullyParallel: false,
      dependencies: ["chromium", "firefox", "webkit"],
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}/robots.txt`,
    timeout: 300_000,
    // Always a fresh build: an old one would test old code.
    reuseExistingServer: false,
    env: {
      NEXT_PUBLIC_API_URL: API_URL,
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
