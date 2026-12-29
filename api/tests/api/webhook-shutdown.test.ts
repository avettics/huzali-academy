import { createHmac } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { paymentProviderEvents } from "@/database/schema";

import { call, createTestApp } from "../support/app";
import { FAKE_SECRET, FakePaystack } from "../support/paystack";

describe("webhooks and shutdown", () => {
  it("finishes an event already being processed before the database closes", async () => {
    const fake = new FakePaystack();
    const client = fake.client();
    // A refund lookup that stays open until the test lets it answer.
    let asked = () => {};
    const lookup = new Promise<void>((resolve) => (asked = resolve));
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    const order: string[] = [];
    const t = await createTestApp({
      paystack: {
        ...client,
        async fetchRefund() {
          asked();
          await held;
          order.push("paystack answered");
          return null;
        },
      },
    });
    const body = JSON.stringify({ event: "refund.processed", data: { id: 4242, amount: 100 } });
    const response = await call(t.app, {
      method: "POST",
      url: "/v1/webhooks/paystack",
      headers: {
        "content-type": "application/json",
        "x-paystack-signature": createHmac("sha512", FAKE_SECRET).update(body).digest("hex"),
      },
      payload: body,
    });
    expect(response.status).toBe(200); // answered before processing
    await lookup;

    const closing = t.app.close().then(() => order.push("closed"));
    await new Promise((r) => setTimeout(r, 100));
    expect(t.isClosed()).toBe(false);
    const [waiting] = await t.db
      .select()
      .from(paymentProviderEvents)
      .where(eq(paymentProviderEvents.eventType, "refund.processed"));
    expect(waiting.processedAt).toBeNull();
    answer();
    await closing;
    expect(order).toEqual(["paystack answered", "closed"]);
    expect(t.isClosed()).toBe(true);
  });

  it("limits how long a client may take to send a request", async () => {
    const t = await createTestApp();
    expect(t.app.server.requestTimeout).toBe(30_000);
    await t.app.close();
  });
});
