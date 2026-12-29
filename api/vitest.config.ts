import { fileURLToPath } from "node:url";

import { configDefaults, defineConfig } from "vitest/config";

export const sharedTest = {
  environment: "node" as const,
  // Test-only values; real secrets come from the environment, never from here.
  env: { RATE_LIMIT_SECRET: "test-only-rate-limit-secret-value" },
};

/*
 * `npm test`: everything that runs in process. The suites that need a real
 * PostgreSQL server have their own configuration and command
 * (vitest.postgres.config.ts, `npm run test:postgres`), where a missing
 * server is a failure; they are not listed here as skipped.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    ...sharedTest,
    globalSetup: ["tests/support/migrated-snapshot.ts"],
    include: ["tests/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "tests/postgres/**"],
    // Each worker holds a PostgreSQL in memory (about 1 GB at its peak).
    maxWorkers: 2,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
