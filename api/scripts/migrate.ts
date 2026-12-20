import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import pg from "pg";

import { applyMigrations } from "../src/database/apply-migrations";

/*
 * Applies pending migrations, only to the database you name.
 *
 *   npm run db:migrate                                  # dry run: shows target and pending
 *   npm run db:migrate -- --apply --confirm <database>@<neon-branch-id>
 *
 * Uses DATABASE_URL_UNPOOLED (the direct connection, as the migration role).
 * The target's database name and Neon branch id are read from the server
 * itself and must match --confirm exactly, so a mis-set URL cannot migrate
 * the wrong branch. Applied migrations are compared with the files first:
 * an edited or unknown applied migration stops everything.
 */
const { values } = parseArgs({
  options: { apply: { type: "boolean", default: false }, confirm: { type: "string" } },
});
const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set.");
// Session advisory locks need a direct connection; a pooled (PgBouncer)
// host would let the lock and the migration land on different sessions.
if (new URL(url).hostname.includes("-pooler")) {
  throw new Error("DATABASE_URL_UNPOOLED points at a pooled host; use the direct endpoint.");
}

type Journal = { entries: { tag: string; when: number }[] };
const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as Journal;
const local = journal.entries.map((e) => ({
  tag: e.tag,
  when: e.when,
  hash: createHash("sha256")
    .update(readFileSync(`drizzle/${e.tag}.sql`, "utf8"))
    .digest("hex"),
}));

const client = new pg.Client({ connectionString: url, enableChannelBinding: true });
await client.connect();
const [{ database, role, branch }] = (
  await client.query(
    "select current_database() as database, current_user as role, current_setting('neon.branch_id', true) as branch",
  )
).rows as { database: string; role: string; branch: string | null }[];
const target = `${database}@${branch ?? "local"}`;
const hasTable = (
  await client.query("select to_regclass('drizzle.__drizzle_migrations') is not null as present")
).rows[0].present as boolean;
const applied = hasTable
  ? ((await client.query("select hash, created_at from drizzle.__drizzle_migrations")).rows as {
      hash: string;
      created_at: string;
    }[])
  : [];
await client.end();

const unknown = applied.filter((a) => !local.some((m) => m.hash === a.hash));
const lastApplied = Math.max(0, ...applied.map((a) => Number(a.created_at)));
const pending = local.filter((m) => !applied.some((a) => a.hash === m.hash));
const outOfOrder = pending.filter((m) => m.when <= lastApplied);

console.log(`Target: ${target} (role ${role})`);
for (const m of local)
  console.log(`  ${applied.some((a) => a.hash === m.hash) ? "applied" : "PENDING"}  ${m.tag}`);
if (unknown.length)
  throw new Error(
    `${unknown.length} applied migration(s) match no local file. Stop and investigate.`,
  );
if (outOfOrder.length)
  throw new Error(
    `Pending migration(s) older than the last applied one: ${outOfOrder.map((m) => m.tag).join(", ")}.`,
  );
if (!pending.length) {
  console.log("Nothing to apply.");
} else if (!values.apply) {
  console.log(`Dry run. To apply: npm run db:migrate -- --apply --confirm ${target}`);
} else if (values.confirm !== target) {
  throw new Error(`--confirm must be exactly "${target}".`);
} else {
  const client = new pg.Client({ connectionString: url, enableChannelBinding: true });
  await client.connect();
  try {
    // One transaction per migration; never needs CREATE on the database
    // (see src/database/apply-migrations.ts).
    const applied = await applyMigrations(client);
    console.log(`Applied ${applied} migration(s) to ${target}.`);
  } finally {
    await client.end();
  }
}
