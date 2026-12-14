import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Huzali: end-to-end build folders, test output, generated API types.
    ".next-e2e-*/**",
    "test-results/**",
    "playwright-report/**",
    "tests/browser/__screenshots__/**",
    "lib/api/schema.ts",
  ]),
]);

export default eslintConfig;
