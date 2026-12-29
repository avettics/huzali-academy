import { defineConfig, mergeConfig } from "vitest/config";

import base, { sharedTest } from "./vitest.config.ts";

/* `npm run test:postgres`: suites that need a real PostgreSQL server. */
export default mergeConfig(
  { resolve: base.resolve },
  defineConfig({
    test: {
      ...sharedTest,
      globalSetup: ["tests/support/postgres-server.ts"],
      include: ["tests/postgres/**/*.test.ts"],
      fileParallelism: false,
      testTimeout: 300_000,
      hookTimeout: 300_000,
    },
  }),
);
