import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

/*
 * unit:    logic and components in jsdom (npm test).
 * browser: the real shell components rendered with fixture data in Chrome,
 *          for layout, responsive, keyboard and theme checks and screenshots
 *          (npm run test:browser). Fixtures only: no live authentication.
 */
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": root } },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: ["tests/unit/**/*.test.{ts,tsx}"],
          setupFiles: ["tests/unit/setup.ts"],
        },
      },
      {
        extends: true,
        plugins: [tailwindcss()],
        optimizeDeps: {
          include: [
            "react",
            "react-dom",
            "react-dom/client",
            "react/jsx-dev-runtime",
            "next-themes",
            "react-hook-form",
            "@hookform/resolvers/zod",
            "zod",
            "lucide-react",
            "@tanstack/react-table",
            "@tanstack/react-query",
            "@testing-library/react",
            "class-variance-authority",
            "clsx",
            "tailwind-merge",
            "sonner",
          ],
        },
        define: { "process.env": "{}" },
        test: {
          name: "browser",
          include: ["tests/browser/**/*.test.tsx"],
          setupFiles: ["tests/browser/setup.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { channel: "chrome" } }),
            instances: [{ browser: "chromium" }],
            viewport: { width: 1440, height: 900 },
            screenshotFailures: false,
          },
        },
      },
    ],
  },
});
