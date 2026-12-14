// Bundles the server into dist/ with esbuild. Dependencies stay external
// (installed with `npm ci --omit=dev` in production); only our source is
// bundled, which also resolves the "@/" path alias.
import { build } from "esbuild";

await build({
  entryPoints: {
    server: "src/server.ts",
    maintenance: "scripts/maintenance.ts",
  },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  packages: "external",
  sourcemap: true,
  logLevel: "info",
});
