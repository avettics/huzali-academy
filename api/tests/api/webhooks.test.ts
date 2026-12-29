import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { paymentProviderEvents } from "@/database/schema";
import { createPaystackClient } from "@/modules/payments/paystack";

import { call, createTestApp } from "../support/app";
import { FAKE_SECRET, FAKE_WEBHOOK_SECRET, FakePaystack } from "../support/paystack";

/* Paystack webhook deliveries over HTTP: what is accepted, stored and refused. */
describe("webhook deliveries", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  afterEach(() => t.app.close());

  const event = (id: number) =>
    JSON.stringify({ event: "charge.success", data: { id, reference: "NOT-OURS-1" } });
  const legacy = (body: string) => ({
    "x-paystack-signature": createHmac("sha512", FAKE_SECRET).update(body).digest("hex"),
  });
  const timestamped = (body: string, at = Date.now()) => {
    const seconds = Math.floor(at / 1000);
    const hex = createHmac("sha512", FAKE_WEBHOOK_SECRET)
      .update(`${seconds}.${body}`)
      .digest("hex");
    return { "paystack-signature": `t=${seconds},v1=k1:${hex}` };
  };
  const deliver = (payload: string, headers: Record<string, string>) =>
    call(t.app, {
      method: "POST",
      url: "/v1/webhooks/paystack",
      headers: { "content-type": "application/json", ...headers },
      payload,
    });
  const stored = () => t.db.select().from(paymentProviderEvents);

  it("stores nothing for a missing, wrong or altered signature, or a signed body that is not JSON", async () => {
    t = await createTestApp({ paystack: new FakePaystack().client() });
    const body = event(1);
    expect((await deliver(body, {})).status).toBe(401);
    expect((await deliver(body, { "x-paystack-signature": "00" })).status).toBe(401);
    expect((await deliver(body.replace("1", "2"), legacy(body))).status).toBe(401);
    // The same JSON with different spacing is different bytes.
    expect((await deliver(JSON.stringify(JSON.parse(body), null, 2), legacy(body))).status).toBe(
      401,
    );
    expect((await deliver("{nope", legacy("{nope"))).status).toBe(400);
    expect(await stored()).toEqual([]);
  });

  it("stores one event for simultaneous and repeated deliveries, each answered 200", async () => {
    t = await createTestApp({ paystack: new FakePaystack().client() });
    const body = event(2);
    const together = await Promise.all(
      Array.from({ length: 5 }, () => deliver(body, legacy(body))),
    );
    expect(together.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect((await deliver(body, legacy(body))).status).toBe(200);
    expect(await stored()).toHaveLength(1);
  });

  it("with a webhook secret, accepts only the timestamped signature, within five minutes", async () => {
    t = await createTestApp({
      paystack: new FakePaystack().client({ webhookSecret: FAKE_WEBHOOK_SECRET }),
    });
    const body = event(3);
    // While a secret key exists Paystack sends both headers.
    expect((await deliver(body, { ...legacy(body), ...timestamped(body) })).status).toBe(200);
    expect((await deliver(event(4), legacy(event(4)))).status).toBe(401);
    expect((await deliver(event(4), timestamped(event(4), Date.now() - 6 * 60_000))).status).toBe(
      401,
    );
    expect(await stored()).toHaveLength(1);
  });
});

describe("a Paystack that does not answer", () => {
  it("is given up on after 15 seconds as unreachable", async () => {
    const silent = createServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const { port } = silent.address() as AddressInfo;
    const client = createPaystackClient(
      new FakePaystack().config({ apiUrl: `http://127.0.0.1:${port}` }),
    );
    const started = Date.now();
    await expect(client.verify("X")).rejects.toMatchObject({ kind: "unreachable" });
    const waited = Date.now() - started;
    expect(waited).toBeGreaterThan(14_000);
    expect(waited).toBeLessThan(20_000);
    silent.closeAllConnections();
    silent.close();
  });
});
