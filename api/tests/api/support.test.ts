import { randomUUID } from "node:crypto";

import { eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  applications,
  auditEvents,
  enrollments,
  feeObligations,
  paymentAllocations,
  paymentAttempts,
  paymentProviderEvents,
  paymentRefunds,
  payments,
  supportContributions,
  supportRefunds,
} from "@/database/schema";
import { maintenanceSteps } from "@/modules/maintenance/run";
import { verifyDueContributions, reconcileSupportRefunds } from "@/modules/support/contributions";

import { call, createTestApp, sessionToken } from "../support/app";
import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { FakePaystack } from "../support/paystack";

/*
 * Support contributions end to end over HTTP, with Paystack mocked: the
 * public form and checkout, server-side verification from webhooks, the
 * return page and maintenance, refunds and disputes, staff views and
 * permissions, and that none of it touches student payments.
 */

const NOTICE = "support-test-notice";
const MINUTE = 60_000;

describe("support contributions", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let token: string;
  let outsider: string;
  const fake = new FakePaystack();

  const admin = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown, as = token) =>
    call(t.app, { method, url: `/v1/admin${url}`, token: as, payload: payload as never });
  // A fresh client address per request: the rate limits have their own test.
  let client = 0;
  const pub = (
    method: "GET" | "POST",
    url: string,
    payload?: unknown,
    ip = `198.51.100.${++client % 250}`,
  ) =>
    call(t.app, {
      method,
      url: `/v1/public/academy/support${url}`,
      payload: payload as never,
      remoteAddress: ip,
    });
  const form = (amountMinor: number, overrides: Record<string, unknown> = {}) => ({
    submissionKey: randomUUID(),
    fullName: "Wanjiru Kamau",
    email: "wanjiru@example.test",
    amountMinor,
    privacyNoticeVersion: NOTICE,
    privacyAcknowledged: true,
    ...overrides,
  });
  /* Posts a webhook and waits for it to be processed (the route answers first). */
  const deliver = async (hook: { body: string; headers: Record<string, string | undefined> }) => {
    const response = await t.app.inject({
      method: "POST",
      url: "/v1/webhooks/paystack",
      headers: hook.headers as Record<string, string>,
      payload: hook.body,
    });
    if (response.statusCode === 200) {
      await vi.waitFor(async () => {
        const open = await t.db
          .select({ id: paymentProviderEvents.id })
          .from(paymentProviderEvents)
          .where(isNull(paymentProviderEvents.processedAt));
        expect(open).toHaveLength(0);
      });
    }
    return response;
  };
  const row = async (reference: string) =>
    (
      await t.db
        .select()
        .from(supportContributions)
        .where(eq(supportContributions.reference, reference))
    )[0];
  const audits = (action: string) =>
    t.db.select().from(auditEvents).where(eq(auditEvents.action, action));
  const start = async (amountMinor: number, overrides: Record<string, unknown> = {}) => {
    const response = await pub("POST", "/contributions", form(amountMinor, overrides));
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body!.data as { reference: string; checkoutUrl: string; status: string };
  };

  beforeAll(async () => {
    t = await createTestApp({ paystack: fake.client() });
    token = sessionToken((await signInAdmin(t.db, ALL_PERMISSIONS)).clerkUserId);
    outsider = sessionToken(
      (
        await signInAdmin(
          t.db,
          ALL_PERMISSIONS.filter((p) => p !== "platform.support.manage"),
        )
      ).clerkUserId,
    );
  });
  afterAll(async () => {
    await t.app.close();
  });

  it("is off by default, independently of admissions, and refuses contributions while off", async () => {
    const off = await pub("GET", "/form");
    expect(off.status).toBe(200);
    expect(off.body!.data).toMatchObject({
      available: false,
      currency: "KES",
      minimumMinor: 500,
      maximumMinor: 15_000_000,
      presetAmountsMinor: [50_000, 100_000, 250_000, 500_000],
      privacyNotice: null,
    });
    expect(off.body!.data).not.toHaveProperty("message");
    expect((await pub("POST", "/contributions", form(500))).status).toBe(503);

    // The amounts are fixed: no setting changes them.
    for (const key of ["support.minimumMinor", "support.presetAmountsMinor", "support.message"]) {
      expect((await admin("PUT", `/settings/${key}`, { value: 100 })).status).toBe(400);
    }

    // The privacy notice alone (as admissions need) does not switch support on.
    await admin("PUT", "/settings/applications.privacyNoticeVersion", { value: NOTICE });
    await admin("PUT", "/settings/applications.privacyNoticeUrl", {
      value: "https://academy.example.test/privacy-notice",
    });
    expect((await pub("GET", "/form")).body!.data.available).toBe(false);

    // Only staff with platform.settings.manage switch it on.
    const settingsless = sessionToken(
      (await signInAdmin(t.db, ["platform.support.manage"])).clerkUserId,
    );
    expect(
      (await admin("PUT", "/settings/support.enabled", { value: true }, settingsless)).status,
    ).toBe(403);
    expect((await admin("PUT", "/settings/support.enabled", { value: true })).status).toBe(200);
    expect((await pub("GET", "/form")).body!.data).toMatchObject({
      available: true,
      privacyNotice: { version: NOTICE },
    });
  });

  it("validates amounts, consent and the privacy notice on the server", async () => {
    const refused = async (body: Record<string, unknown>) =>
      (await pub("POST", "/contributions", body)).status;
    expect(await refused(form(400))).toBe(400); // below KES 5
    expect(await refused(form(15_000_100))).toBe(400); // above KES 150,000
    expect(await refused(form(550))).toBe(400); // not whole shillings
    expect(await refused(form(0))).toBe(400);
    expect(await refused(form(500.5))).toBe(400);
    expect(await refused(form(500, { privacyAcknowledged: false }))).toBe(400);
    expect(await refused(form(500, { privacyNoticeVersion: "old" }))).toBe(400);
    expect(await refused(form(500, { email: "not-an-email" }))).toBe(400);
    expect(fake.transactions.size).toBe(0);
    expect(await t.db.select().from(supportContributions)).toHaveLength(0);
  });

  it("takes a KES 5 contribution: one checkout, verified with Paystack before it counts", async () => {
    const body = form(500);
    const first = await pub("POST", "/contributions", body);
    expect(first.status).toBe(201);
    const { reference, checkoutUrl } = first.body!.data;
    expect(reference).toMatch(/^HZS-[A-Z0-9]{16}$/);
    expect(checkoutUrl).toMatch(/^https:\/\/checkout\.paystack\.com\//);

    // The same form sent again: same contribution, same checkout, no second charge.
    const again = await pub("POST", "/contributions", body);
    expect(again.body!.data).toEqual(first.body!.data);
    expect(fake.transactions.size).toBe(1);
    const initialize = fake.requests.find((r) => r.path === "/transaction/initialize")!;
    expect(initialize.body).toMatchObject({
      amount: 500,
      currency: "KES",
      reference,
      callback_url: "http://localhost:3000/support",
      metadata: { purpose: "support", supportReference: reference },
    });
    // The same key with a different amount is refused.
    expect((await pub("POST", "/contributions", { ...body, amountMinor: 1000 })).status).toBe(409);

    // Back from checkout before paying: still pending, and the return alone proves nothing.
    expect((await pub("GET", `/contributions/${reference}`)).body!.data).toEqual({
      reference,
      status: "pending",
      amountMinor: 500,
      currency: "KES",
    });

    fake.settle(reference, { channel: "mobile_money" });
    const hook = fake.webhook(reference);
    const tampered = await deliver({
      ...hook,
      body: hook.body.replace('"amount":500', '"amount":5'),
    });
    expect(tampered.statusCode).toBe(401);
    expect((await row(reference)).status).toBe("pending");
    expect((await deliver(hook)).statusCode).toBe(200);
    expect((await deliver(hook)).statusCode).toBe(200); // Paystack may deliver twice.

    const paid = await row(reference);
    expect(paid).toMatchObject({ status: "succeeded", channel: "mobile_money", amountMinor: 500 });
    expect(paid.providerTransactionId).toBeTruthy();
    expect(await audits("support_contribution.received")).toHaveLength(1);
    expect((await pub("GET", `/contributions/${reference}`)).body!.data.status).toBe("succeeded");
  });

  it("takes custom card amounts, and reports failed, cancelled and mismatched checkouts honestly", async () => {
    const card = await start(250_000);
    fake.settle(card.reference, { channel: "card" });
    expect((await pub("GET", `/contributions/${card.reference}`)).body!.data.status).toBe(
      "succeeded",
    );

    const failed = await start(1_000);
    fake.settle(failed.reference, { status: "failed" });
    expect((await pub("GET", `/contributions/${failed.reference}`)).body!.data.status).toBe(
      "failed",
    );

    // Never paid: abandoned once Paystack reports it so and the link is stale.
    const abandoned = await start(2_000);
    fake.settle(abandoned.reference, { status: "abandoned" });
    await verifyDueContributions(t.db, fake.client(), new Date(Date.now() + 31 * MINUTE));
    expect((await row(abandoned.reference)).status).toBe("abandoned");
    expect((await pub("GET", `/contributions/${abandoned.reference}`)).body!.data.status).toBe(
      "cancelled",
    );

    // Paystack reports a different amount: never counted; staff review it.
    const odd = await start(3_000);
    fake.settle(odd.reference, { amount: 300 });
    expect((await pub("GET", `/contributions/${odd.reference}`)).body!.data.status).toBe("pending");
    expect((await row(odd.reference)).status).toBe("mismatch");
    expect(await audits("support_contribution.mismatch")).toHaveLength(1);
  });

  it("recovers a missed webhook through maintenance", async () => {
    const quiet = await start(5_000);
    fake.settle(quiet.reference, { channel: "card" });
    // No webhook, nobody returns: the scheduled check finds it.
    const steps = maintenanceSteps(t.db, fake.client()).map((s) => s.name);
    expect(steps).toEqual(expect.arrayContaining(["supportChecks", "supportRefundChecks"]));
    expect(
      await verifyDueContributions(t.db, fake.client(), new Date(Date.now() + 6 * MINUTE)),
    ).toBeGreaterThan(0);
    expect((await row(quiet.reference)).status).toBe("succeeded");
  });

  it("records partial and full refunds once, from webhooks and from the scheduled sweep", async () => {
    const partial = await start(100_000);
    fake.settle(partial.reference);
    await pub("GET", `/contributions/${partial.reference}`);
    const refund = fake.refund(partial.reference, { amount: 40_000, status: "pending" });
    expect((await deliver(fake.refundWebhook(refund.id))).statusCode).toBe(200);
    expect((await deliver(fake.refundWebhook(refund.id))).statusCode).toBe(200);
    const paid = await row(partial.reference);
    let refunds = await t.db
      .select()
      .from(supportRefunds)
      .where(eq(supportRefunds.contributionId, paid.id));
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ amountMinor: 40_000, status: "pending" });

    fake.setRefundStatus(refund.id, "processed");
    await deliver(fake.refundWebhook(refund.id));
    refunds = await t.db
      .select()
      .from(supportRefunds)
      .where(eq(supportRefunds.contributionId, paid.id));
    expect(refunds).toHaveLength(1);
    expect(refunds[0].status).toBe("processed");

    // A full refund whose webhook never arrives: the sweep finds it.
    const full = await start(50_000);
    fake.settle(full.reference);
    await pub("GET", `/contributions/${full.reference}`);
    fake.refund(full.reference, { status: "processed" });
    await reconcileSupportRefunds(t.db, fake.client());
    await reconcileSupportRefunds(t.db, fake.client());
    const fullRow = await row(full.reference);
    const fullRefunds = await t.db
      .select()
      .from(supportRefunds)
      .where(eq(supportRefunds.contributionId, fullRow.id));
    expect(fullRefunds).toHaveLength(1);
    expect(fullRefunds[0]).toMatchObject({ amountMinor: 50_000, status: "processed" });
    // Refund history is final and permanent.
    await expect(
      t.db
        .update(supportRefunds)
        .set({ status: "pending" })
        .where(eq(supportRefunds.id, fullRefunds[0].id)),
    ).rejects.toThrow();
    await expect(
      t.db.delete(supportContributions).where(eq(supportContributions.id, fullRow.id)),
    ).rejects.toThrow();
    await expect(
      t.db
        .update(supportContributions)
        .set({ amountMinor: 1 })
        .where(eq(supportContributions.id, fullRow.id)),
    ).rejects.toThrow();
  });

  it("notes disputes on contributions for staff", async () => {
    const disputed = await start(10_000);
    fake.settle(disputed.reference);
    await pub("GET", `/contributions/${disputed.reference}`);
    const dispute = fake.dispute(disputed.reference);
    expect((await deliver(fake.disputeWebhook(dispute.id))).statusCode).toBe(200);
    const [noted] = await audits("support_contribution.dispute_reported");
    expect(noted.entityId).toBe((await row(disputed.reference)).id);
    expect(noted.data).toMatchObject({ providerDisputeId: String(dispute.id) });
  });

  it("gives staff verified totals per currency, the list, details and a Paystack check", async () => {
    const summary = await admin("GET", "/support/summary");
    expect(summary.status, JSON.stringify(summary.body)).toBe(200);
    // Succeeded: 500 + 250,000 + 5,000 + 100,000 + 50,000 + 10,000.
    // Refunded (processed): 40,000 + 50,000. Nothing still pending.
    expect(summary.body!.data).toEqual({
      mode: "test",
      totals: [
        {
          currency: "KES",
          succeeded: 6,
          grossMinor: 415_500,
          refundedMinor: 90_000,
          pendingRefundMinor: 0,
          netMinor: 325_500,
        },
      ],
      pending: 0,
      failed: 1,
      abandoned: 1,
      review: 1,
    });

    const list = await admin("GET", "/support/contributions?status=succeeded&search=wanjiru");
    expect(list.status).toBe(200);
    expect(list.body!.data).toHaveLength(6);
    expect(list.body!.data[0]).not.toHaveProperty("email");

    const target = list.body!.data.find((c: { amountMinor: number }) => c.amountMinor === 100_000);
    expect(target).toMatchObject({ refundedMinor: 40_000, pendingRefundMinor: 0 });
    const detail = await admin("GET", `/support/contributions/${target.id}`);
    expect(detail.status, JSON.stringify(detail.body)).toBe(200);
    expect(detail.body!.data.contribution).toMatchObject({
      email: "wanjiru@example.test",
      refundedMinor: 40_000,
      netMinor: 60_000,
    });
    expect(detail.body!.data.refunds).toHaveLength(1);
    expect(detail.body!.data.history.map((h: { action: string }) => h.action)).toEqual(
      expect.arrayContaining(["support_contribution.received", "support_refund.recorded"]),
    );
    expect(await audits("support_contribution.viewed")).toHaveLength(1);

    const checked = await admin("POST", `/support/contributions/${target.id}/check`);
    expect(checked.status, JSON.stringify(checked.body)).toBe(200);
    expect(checked.body!.data).toMatchObject({ status: "succeeded", refunds: 1 });
    expect(await t.db.select().from(supportRefunds)).toHaveLength(2);
  });

  it("refuses staff without platform.support.manage, and records nothing for them", async () => {
    const [any] = await t.db.select().from(supportContributions).limit(1);
    const before = (await audits("support_contribution.viewed")).length;
    for (const [method, url] of [
      ["GET", "/support/summary"],
      ["GET", "/support/contributions"],
      ["GET", `/support/contributions/${any.id}`],
      ["POST", `/support/contributions/${any.id}/check`],
    ] as const) {
      expect((await admin(method, url, undefined, outsider)).status, url).toBe(403);
    }
    expect((await call(t.app, { method: "GET", url: "/v1/admin/support/summary" })).status).toBe(
      401,
    );
    expect(await audits("support_contribution.viewed")).toHaveLength(before);
  });

  it("rate-limits contributions per client", async () => {
    const ip = "203.0.113.99";
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++)
      statuses.push((await pub("POST", "/contributions", form(400), ip)).status);
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("never touches student payments, fees, applications or enrolments", async () => {
    for (const table of [
      payments,
      paymentAttempts,
      paymentAllocations,
      paymentRefunds,
      feeObligations,
      applications,
      enrollments,
    ]) {
      expect(await t.db.select().from(table)).toHaveLength(0);
    }
  });

  it("hides the form again when switched off; contributions already made are kept", async () => {
    await admin("PUT", "/settings/support.enabled", { value: false });
    expect((await pub("GET", "/form")).body!.data.available).toBe(false);
    expect((await pub("POST", "/contributions", form(500))).status).toBe(503);
    expect((await admin("GET", "/support/summary")).body!.data.totals[0].succeeded).toBe(6);
  });
});
