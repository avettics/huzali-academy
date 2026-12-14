// Fails if lib/api/schema.ts differs from what ../api/openapi.json generates,
// so the admin contract cannot silently drift from the backend.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const source = process.env.OPENAPI_SOURCE ?? "../api/openapi.json";
const dir = mkdtempSync(join(tmpdir(), "huzali-admin-api-"));
const out = join(dir, "schema.ts");
try {
  execFileSync("npx", ["openapi-typescript", source, "-o", out], { stdio: "ignore" });
  const fresh = readFileSync(out, "utf8");
  const current = readFileSync("lib/api/schema.ts", "utf8");
  if (fresh !== current) {
    console.error(`lib/api/schema.ts is out of date with ${source}. Run: npm run api:types`);
    process.exit(1);
  }
  console.log(`lib/api/schema.ts matches ${source}.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
