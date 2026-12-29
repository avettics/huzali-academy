import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { Client } from "pg";

import { applyMigrations } from "../../src/database/apply-migrations";
import { assertSafeTestServer } from "./postgres";

/*
 * Prepares the real PostgreSQL server for `npm run test:postgres`, once per
 * run. These tests are mandatory, so anything missing is an error here,
 * never a skipped suite.
 *
 * - By default it starts a throwaway PostgreSQL 18 (production's major
 *   version) from locally installed binaries: loopback only, random port and
 *   passwords, its own temporary folder, removed at the end. The production
 *   role script is applied to two databases on it for the role suites.
 * - With TEST_DATABASE_URL set, that server is used instead (see
 *   docs/testing.md). Database roles belong to a whole server, so they are
 *   never created on one we did not start: the four role URLs must be given.
 */
const MAJOR = 18;
const ROLE_URLS = [
  "TEST_RUNTIME_DATABASE_URL",
  "TEST_MIGRATOR_DATABASE_URL",
  "TEST_MAINTENANCE_RUNTIME_URL",
  "TEST_MAINTENANCE_MIGRATOR_URL",
] as const;

function findBinaries() {
  const candidates = [
    process.env.TEST_POSTGRES_BIN,
    `/usr/lib/postgresql/${MAJOR}/bin`,
    `/opt/homebrew/opt/postgresql@${MAJOR}/bin`,
    ...(process.env.PATH ?? "").split(delimiter),
  ];
  const found = candidates.find(
    (dir) => dir && existsSync(join(dir, "initdb")) && existsSync(join(dir, "pg_ctl")),
  );
  if (!found) {
    throw new Error(
      `The PostgreSQL tests need a server and none is available. Install PostgreSQL ${MAJOR}, ` +
        "or set TEST_POSTGRES_BIN to the folder holding its initdb and pg_ctl, " +
        "or set TEST_DATABASE_URL (see docs/testing.md).",
    );
  }
  return found;
}

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        typeof address === "object" && address ? resolve(address.port) : reject(new Error("port")),
      );
    });
  });
}

async function withClient<T>(url: string, work: (client: Client) => Promise<T>) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

async function startServer() {
  const bin = findBinaries();
  const folder = mkdtempSync(join(tmpdir(), "huzali-postgres-"));
  const data = join(folder, "data");
  const password = randomBytes(16).toString("hex");
  const port = await freePort();
  const run = (command: string, args: string[]) =>
    execFileSync(join(bin, command), args, { stdio: "pipe" });
  const stop = () => {
    try {
      run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
  writeFileSync(join(folder, "password"), password, { mode: 0o600 });
  try {
    run("initdb", [
      ...["-D", data, "-U", "postgres", "-E", "UTF8", "--locale=C"],
      ...["--auth=scram-sha-256", `--pwfile=${join(folder, "password")}`],
    ]);
    // stdio is ignored: the server would otherwise hold this process's pipes open.
    execFileSync(
      join(bin, "pg_ctl"),
      [
        ...["-D", data, "-w", "-l", join(folder, "server.log")],
        "-o",
        `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`,
        "start",
      ],
      { stdio: "ignore" },
    );
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  const url = (database: string, role = "postgres", secret = password) =>
    `postgres://${role}:${secret}@127.0.0.1:${port}/${database}`;
  return { url, stop };
}

/* The databases the role suites use: migrated, then the production role script. */
async function provisionRoles(url: (db: string, role?: string, secret?: string) => string) {
  const script = readFileSync("docs/database/least-privilege-roles.sql", "utf8")
    .split("\n")
    .filter((line) => !line.startsWith("\\")) // psql commands
    .join("\n");
  const secrets = {
    huzali_runtime: randomBytes(16).toString("hex"),
    huzali_migrator: randomBytes(16).toString("hex"),
  };
  const databases = ["huzali_roles_test_api", "huzali_roles_test_maintenance"];
  for (const name of databases) {
    await withClient(url("postgres"), (c) => c.query(`CREATE DATABASE ${name}`));
    await withClient(url(name), async (c) => {
      await applyMigrations(c);
      await c.query(script);
    });
  }
  await withClient(url("postgres"), async (c) => {
    for (const [role, secret] of Object.entries(secrets)) {
      await c.query(`ALTER ROLE ${role} PASSWORD '${secret}'`);
    }
  });
  const [api, maintenance] = databases.map((name) => ({
    runtime: url(name, "huzali_runtime", secrets.huzali_runtime),
    migrator: url(name, "huzali_migrator", secrets.huzali_migrator),
  }));
  process.env.TEST_RUNTIME_DATABASE_URL = api.runtime;
  process.env.TEST_MIGRATOR_DATABASE_URL = api.migrator;
  process.env.TEST_MAINTENANCE_RUNTIME_URL = maintenance.runtime;
  process.env.TEST_MAINTENANCE_MIGRATOR_URL = maintenance.migrator;
}

export default async function setup() {
  // The maintenance and server suites run the built files, so build this source.
  execFileSync(process.execPath, ["scripts/build.mjs"], { stdio: "pipe" });

  let stop = () => {};
  if (process.env.TEST_DATABASE_URL) {
    assertSafeTestServer(process.env.TEST_DATABASE_URL, [
      process.env.DATABASE_URL,
      process.env.DATABASE_URL_UNPOOLED,
    ]);
    const missing = ROLE_URLS.filter((name) => !process.env[name]);
    if (missing.length) {
      throw new Error(
        `With TEST_DATABASE_URL set, these are required too: ${missing.join(", ")} (see docs/testing.md).`,
      );
    }
  } else {
    const server = await startServer();
    stop = server.stop;
    try {
      process.env.TEST_DATABASE_URL = server.url("postgres");
      await provisionRoles(server.url);
    } catch (error) {
      stop();
      throw error;
    }
  }
  try {
    const version = await withClient(
      process.env.TEST_DATABASE_URL,
      async (c) => (await c.query<{ server_version_num: string }>("SHOW server_version_num")).rows,
    );
    const major = Math.floor(Number(version[0].server_version_num) / 10_000);
    if (major !== MAJOR) {
      throw new Error(`These tests need PostgreSQL ${MAJOR}, as in production; got ${major}.`);
    }
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
