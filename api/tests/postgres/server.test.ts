import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { connect, type AddressInfo } from "node:net";

import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";

import { requiredTestUrl } from "../support/postgres";

/*
 * The production build (dist/server.js) as a real process, NODE_ENV
 * production, connected as huzali_runtime: start-up, health, readiness,
 * graceful shutdown with a request in flight, and refusing to start on bad
 * configuration. Nothing outside this machine is contacted.
 */
const API_DIR = new URL("../..", import.meta.url).pathname;
const databaseUrl = requiredTestUrl("TEST_RUNTIME_DATABASE_URL");
const SECRET = "server-test-rate-limit-secret-0123456789";

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

const children: ReturnType<typeof spawn>[] = [];
afterEach(() => {
  for (const child of children.splice(0)) if (child.exitCode === null) child.kill("SIGKILL");
});

function start(env: Record<string, string>) {
  const child = spawn(process.execPath, ["--enable-source-maps", "dist/server.js"], {
    cwd: API_DIR,
    env: {
      PATH: process.env.PATH ?? "",
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      DATABASE_URL: databaseUrl,
      RATE_LIMIT_SECRET: SECRET,
      CLERK_SECRET_KEY: "sk_test_placeholder",
      CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("clerk.example.test$").toString("base64")}`,
      ACADEMY_URL: "https://academy.example.test",
      ADMIN_URL: "https://admin.example.test",
      API_URL: "https://api.example.test",
      ...env,
    },
  });
  children.push(child);
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  return { child, exited, output: () => out };
}

async function startReady() {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const server = start({ PORT: String(port) });
  for (let i = 0; i < 300; i++) {
    const ready = await fetch(`${url}/ready`).catch(() => null);
    if (ready?.ok) return { ...server, port, url };
    if (server.child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`The server did not become ready:\n${server.output()}`);
}

describe("production server process", () => {
  it("serves, keeps docs private, and stops cleanly after finishing a request in flight", async () => {
    const { child, exited, output, port, url } = await startReady();
    expect(await (await fetch(`${url}/health`)).json()).toEqual({ data: { status: "ok" } });
    expect((await fetch(`${url}/v1/public/academy/intakes`)).status).toBe(200);
    expect((await fetch(`${url}/docs`)).status).toBe(404);
    expect((await fetch(`${url}/openapi.json`)).status).toBe(404);
    expect((await fetch(`${url}/v1/admin/me`)).status).toBe(401);

    // Headers and half a body are sent, SIGTERM arrives, then the rest.
    const body = JSON.stringify({ kind: "contact" });
    const socket = connect(port, "127.0.0.1");
    let reply = "";
    socket.on("data", (d) => (reply += d));
    const closed = new Promise((resolve) => socket.on("close", resolve));
    socket.write(
      `POST /v1/public/academy/enquiries HTTP/1.1\r\nhost: x\r\ncontent-type: application/json\r\ncontent-length: ${body.length}\r\n\r\n${body.slice(0, 5)}`,
    );
    await new Promise((r) => setTimeout(r, 300));
    child.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
    socket.write(body.slice(5));
    await closed;
    expect(reply).toContain("HTTP/1.1 400");
    expect(reply).toContain("validation_failed");
    expect(await exited).toBe(0);
    expect(output()).toContain("shutting down");
    // No credentials or addresses in anything it logged.
    expect(output()).not.toContain(new URL(databaseUrl).password);
    expect(output()).not.toContain(SECRET);
    await expect(fetch(`${url}/health`)).rejects.toThrow();
  });

  it("cuts off a client too slow to send its request, but never a handler at work; stops anyway if one is stuck", async () => {
    const { child, exited, output, port, url } = await startReady();
    const migrator = new pg.Client({
      connectionString: requiredTestUrl("TEST_MIGRATOR_DATABASE_URL"),
    });
    await migrator.connect();
    const blockIntakes = async () => {
      await migrator.query("begin");
      await migrator.query("lock table intakes in access exclusive mode");
    };

    // One client sends half a request and stops. Another sends all of its
    // request, and its handler waits longer than that limit for the database.
    await blockIntakes();
    const started = Date.now();
    let answered = false;
    const patient = fetch(`${url}/v1/public/academy/intakes`).then(
      (r) => {
        answered = true;
        return r.status;
      },
      () => "cut off",
    );
    const socket = connect(port, "127.0.0.1");
    let reply = "";
    socket.on("data", (d) => (reply += d));
    const closed = new Promise((resolve) => socket.on("close", resolve));
    socket.write(
      "POST /v1/public/academy/enquiries HTTP/1.1\r\nhost: x\r\ncontent-type: application/json\r\ncontent-length: 500\r\n\r\n{",
    );
    await closed;
    const waited = Date.now() - started;
    expect(reply).toContain("HTTP/1.1 408");
    expect(waited).toBeGreaterThan(29_000);
    expect(waited).toBeLessThan(40_000);
    // The complete request is past the limit too, and still being served.
    expect(answered).toBe(false);
    await migrator.query("rollback");
    expect(await patient).toBe(200);

    // A handler that never finishes holds shutdown only to its deadline.
    await blockIntakes();
    const stuck = fetch(`${url}/v1/public/academy/intakes`).then(
      () => "answered",
      () => "cut off",
    );
    await new Promise((r) => setTimeout(r, 500));
    const stopping = Date.now();
    child.kill("SIGTERM");
    expect(await exited).toBe(1);
    expect(Date.now() - stopping).toBeLessThan(13_000);
    expect(await stuck).toBe("cut off");
    expect(output()).toContain("shutting down");
    await migrator.query("rollback");
    await migrator.end();
  });

  it("refuses to start on invalid configuration, naming variables and not values", async () => {
    const { exited, output } = start({
      PORT: "4999",
      API_URL: "http://insecure.example.test",
      PAYSTACK_SECRET_KEY: "sk_live_do-not-print",
      PAYSTACK_MODE: "test",
    });
    expect(await exited).toBe(1);
    expect(output()).toContain("API_URL: Must use https in production.");
    expect(output()).toContain("PAYSTACK_MODE");
    expect(output()).not.toContain("do-not-print");
  });

  it("exits instead of serving when its port is taken", async () => {
    const { port } = await startReady();
    const second = start({ PORT: String(port) });
    expect(await second.exited).toBe(1);
  });
});
