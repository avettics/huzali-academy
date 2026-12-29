import { createServer, type AddressInfo } from "node:net";

import { expect, it } from "vitest";

import { createDatabase } from "@/database/client";

/*
 * What the client sends when it connects, read from the wire. Neon accepts a
 * `statement_timeout` start-up parameter and silently ignores it, so a real
 * PostgreSQL server cannot show the difference; only `options` works on both.
 */
async function startupMessage(statementTimeoutMs?: number) {
  let received: (text: string) => void;
  const message = new Promise<string>((resolve) => (received = resolve));
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", (data) => {
      received(data.toString("latin1"));
      socket.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const database = createDatabase({
    url: `postgresql://user:password@127.0.0.1:${port}/db`,
    statementTimeoutMs,
  });
  await expect(database.ping()).rejects.toThrow();
  await database.close();
  await new Promise((resolve) => server.close(resolve));
  return message;
}

it("asks for a statement limit in the way Neon honours", async () => {
  const message = await startupMessage(120_000);
  expect(message).toContain("options\0-c statement_timeout=120000\0");
  expect(message).not.toContain("\0statement_timeout\0");
});

it("asks for no limit unless told to, so the pooler accepts the connection", async () => {
  expect(await startupMessage()).not.toContain("options");
});
