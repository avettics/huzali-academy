import { createHmac, randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import {
  applications,
  auditEvents,
  feeObligations,
  paymentAllocations,
  paymentAttempts,
  paymentProviderEvents,
  payments,
  reconciliationIssues,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { listPublicIntakes } from "@/modules/academy/public-intakes";
import { publishIntake, suspendIntake } from "@/modules/academy/intakes";
import {
  checkOwnPayment,
  getOwnApplication,
  startOwnPayment,
  submitApplication,
} from "@/modules/admissions/public";
import {
  lapseUnpaidApplications,
  startCheckout,
  verifyAttempt,
  verifyDueAttempts,
} from "@/modules/payments/online";
import { createPaystackClient } from "@/modules/payments/paystack";
import { processPendingEvents, storeEvent } from "@/modules/payments/webhooks";
import { resolveReconciliationIssue } from "@/modules/payments/admin";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { expectCode } from "../support/expect";
import { FAKE_SECRET, FAKE_WEBHOOK_SECRET, FakePaystack } from "../support/paystack";

/*
 * Online payment rules, with Paystack MOCKED (FakePaystack). The real
 * client, verification and recording code runs; only Paystack's HTTP API
 * is simulated. Nothing here says anything about real Paystack behaviour.
 */

const during = new Date("2026-12-20T09:00:00Z");
const NOTICE = "test-notice-v1";
const FEE = 999_900;
const minutes = (n: number) => new Date(during.getTime() + n * 60_000);

describe("online payments (mocked Paystack)", () => {
  let db: Database;
  let admin: AdminContext;
  let setup: Awaited<ReturnType<typeof configureEastleigh>>;
  let fake: FakePaystack;
  let n = 0;

  async function apply() {
    n++;
    const submitted = await submitApplication(
      { db, clientId: `198.51.100.${n}`, now: during },
      {
        submissionKey: randomUUID(),
        intakeSlug: "eastleigh-intake",
        programmeSlug: "beauty-training-programme",
        fullName: "Amina Hassan",
        phone: `0712 000 ${String(100 + n)}`,
        email: `payer${n}@example.test`,
        privacyNoticeVersion: NOTICE,
        privacyAcknowledged: true,
      },
    );
    const [row] = await db
      .select()
      .from(applications)
      .where(eq(applications.reference, submitted.reference));
    return { row, token: submitted.accessToken };
  }
  const attemptsOf = (applicationId: string) =>
    db.select().from(paymentAttempts).where(eq(paymentAttempts.applicationId, applicationId));
  const issuesOf = (applicationId: string) =>
    db
      .select()
      .from(reconciliationIssues)
      .where(eq(reconciliationIssues.applicationId, applicationId));
  const registration = async (applicationId: string) =>
    (
      await db.select().from(feeObligations).where(eq(feeObligations.applicationId, applicationId))
    )[0];

  async function checkout(row: typeof applications.$inferSelect, at = minutes(1)) {
    const result = await startCheckout(db, fake.client(), row, at);
    const attempts = await attemptsOf(row.id);
    return { result, attempt: attempts.find((a) => a.status === "pending")! };
  }

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    setup = await configureEastleigh(admin);
    await publishIntake(admin, setup.intake.id);
    await updateSetting(admin, "applications.privacyNoticeVersion", NOTICE);
    await updateSetting(admin, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    fake = new FakePaystack();
  });

  describe("webhook signatures", () => {
    const body = Buffer.from('{"event":"charge.success","data":{"reference":"X"}}');
    const now = new Date("2026-12-20T09:00:00Z");
    const t = Math.floor(now.getTime() / 1000);
    const sign = (secret: string, payload: string | Buffer) =>
      createHmac("sha512", secret).update(payload).digest("hex");

    it("checks x-paystack-signature (HMAC-SHA512 of the raw body with the secret key)", () => {
      const client = fake.client();
      expect(client.verifyWebhook({ "x-paystack-signature": sign(FAKE_SECRET, body) }, body)).toBe(
        true,
      );
      expect(client.verifyWebhook({ "x-paystack-signature": sign("other", body) }, body)).toBe(
        false,
      );
      const altered = Buffer.from(body.toString().replace("X", "Y"));
      expect(
        client.verifyWebhook({ "x-paystack-signature": sign(FAKE_SECRET, body) }, altered),
      ).toBe(false);
      expect(client.verifyWebhook({}, body)).toBe(false);
      expect(client.verifyWebhook({ "x-paystack-signature": "abc" }, body)).toBe(false);
    });

    it("checks the timestamped paystack-signature scheme when a webhook secret is set", () => {
      const client = fake.client({ webhookSecret: FAKE_WEBHOOK_SECRET });
      const good = sign(FAKE_WEBHOOK_SECRET, `${t}.${body.toString()}`);
      const header = (ts: number, hex: string) => ({
        "paystack-signature": `t=${ts},v1=k1:${hex}`,
      });
      expect(client.verifyWebhook(header(t, good), body, now)).toBe(true);
      // Several signatures (key rotation): any valid one is enough.
      expect(
        client.verifyWebhook(
          { "paystack-signature": `t=${t},v1=k0:${"0".repeat(128)},v1=k1:${good}` },
          body,
          now,
        ),
      ).toBe(true);
      // Outside the 300-second tolerance, or signed with something else.
      expect(client.verifyWebhook(header(t, good), body, new Date(now.getTime() + 301_000))).toBe(
        false,
      );
      expect(
        client.verifyWebhook(header(t, sign(FAKE_SECRET, `${t}.${body.toString()}`)), body, now),
      ).toBe(false);
      // With a webhook secret configured, the other scheme is not accepted.
      expect(client.verifyWebhook({ "x-paystack-signature": sign(FAKE_SECRET, body) }, body)).toBe(
        false,
      );
    });

    it("only sends applicants to allowed https checkout hosts", () => {
      const client = fake.client();
      expect(client.isCheckoutUrl("https://checkout.paystack.com/abc")).toBe(true);
      expect(client.isCheckoutUrl("http://checkout.paystack.com/abc")).toBe(false);
      expect(client.isCheckoutUrl("https://checkout.paystack.com.evil.test/abc")).toBe(false);
      expect(client.isCheckoutUrl("https://user:pw@checkout.paystack.com/abc")).toBe(false);
      expect(client.isCheckoutUrl("not a url")).toBe(false);
    });
  });

  it("charges exactly the fee owed, in its currency, with our reference and the Academy return address", async () => {
    const { row } = await apply();
    const { result, attempt } = await checkout(row);
    expect(result.status).toBe("redirect");
    const [request] = fake.requests;
    expect(request.authorization).toBe(`Bearer ${FAKE_SECRET}`);
    expect(request.body).toEqual({
      email: row.email,
      amount: FEE,
      currency: "KES",
      reference: attempt.reference,
      callback_url: "http://localhost:3000/apply/application",
      metadata: { applicationReference: row.reference, paymentAttemptId: attempt.id },
    });
    expect(attempt.reference).toMatch(/^[A-Za-z0-9-]+$/);
    // Configured channels are passed on.
    await updateSetting(admin, "payments.checkoutChannels", ["card", "mobile_money"]);
    const other = await apply();
    await checkout(other.row);
    expect(fake.requests.at(-1)!.body).toMatchObject({ channels: ["card", "mobile_money"] });
  });

  it("never records a payment Paystack reports for the wrong amount, currency or mode", async () => {
    for (const [outcome, kind] of [
      [{ amount: FEE - 100 }, "amount_mismatch"],
      [{ currency: "USD" }, "currency_mismatch"],
      [{ domain: "live" }, "mode_mismatch"],
    ] as const) {
      const { row, token } = await apply();
      const { attempt } = await checkout(row);
      fake.settle(attempt.reference, outcome);
      expect(await verifyAttempt(db, fake.client(), attempt, minutes(2))).toBe("mismatch");
      expect(await db.select().from(payments).where(eq(payments.applicationId, row.id))).toEqual(
        [],
      );
      expect((await registration(row.id)).status).toBe("outstanding");
      expect((await issuesOf(row.id)).map((i) => i.kind)).toEqual([kind]);
      const view = await getOwnApplication(
        { db, clientId: `x${n}`, now: minutes(3), paystack: fake.client() },
        token,
      );
      expect(view.payment).toMatchObject({ state: "review", canPay: false });
      // No new checkout while staff review it.
      await expectCode(startCheckout(db, fake.client(), row, minutes(3)), "conflict");
    }
  });

  it("verifies an ambiguous start before allowing another, and never double-charges", async () => {
    const { row } = await apply();
    fake.failInitialize = "network";
    await expectCode(startCheckout(db, fake.client(), row, minutes(1)), "unavailable");
    let [attempt] = await attemptsOf(row.id);
    expect(attempt.status).toBe("unknown");

    // Paystack still unreachable: the attempt stays unresolved and blocks a new one.
    fake.failInitialize = null;
    fake.failVerify = "network";
    await expectCode(startCheckout(db, fake.client(), row, minutes(2)), "conflict");
    fake.failVerify = null;
    // Paystack has never heard of it, but it is recent: still wait.
    await expectCode(startCheckout(db, fake.client(), row, minutes(3)), "conflict");
    // After the grace period it is abandoned and a fresh checkout is allowed.
    const result = await startCheckout(db, fake.client(), row, minutes(40));
    expect(result.status).toBe("redirect");
    const attempts = await attemptsOf(row.id);
    expect(attempts.map((a) => a.status).sort()).toEqual(["abandoned", "pending"]);
    [attempt] = attempts.filter((a) => a.status === "pending");
    expect(fake.transactions.size).toBe(1);
  });

  it("marks a refused start failed and lets the applicant retry; a failed charge too", async () => {
    const { row, token } = await apply();
    fake.failInitialize = "rejected";
    await expectCode(startCheckout(db, fake.client(), row, minutes(1)), "unavailable");
    expect((await attemptsOf(row.id))[0].status).toBe("failed");
    fake.failInitialize = null;
    const { attempt } = await checkout(row, minutes(2));
    fake.settle(attempt.reference, { status: "failed" });
    expect(await verifyAttempt(db, fake.client(), attempt, minutes(3))).toBe("failed");
    const view = await getOwnApplication(
      { db, clientId: "y", now: minutes(4), paystack: fake.client() },
      token,
    );
    expect(view.payment).toMatchObject({ state: "unsuccessful", canPay: true });
    const retry = await startCheckout(db, fake.client(), row, minutes(5));
    expect(retry.status).toBe("redirect");
  });

  it("lets an applicant pay again after abandoning checkout, but waits on a payment in progress", async () => {
    const { row, token } = await apply();
    const first = await startCheckout(db, fake.client(), row, minutes(1));
    // Within the reuse window the same checkout is offered again (no second charge possible).
    expect(await startCheckout(db, fake.client(), row, minutes(10))).toEqual(first);

    // Paystack reports the unpaid checkout as abandoned: after the window a fresh one is allowed.
    const view = await checkOwnPayment(
      { db, clientId: "z", now: minutes(40), paystack: fake.client() },
      token,
    );
    expect(view.payment).toMatchObject({ state: "unsuccessful", canPay: true });
    const second = await startCheckout(db, fake.client(), row, minutes(41));
    expect(second.status).toBe("redirect");
    expect(second).not.toEqual(first);
    expect((await attemptsOf(row.id)).map((a) => a.status).sort()).toEqual([
      "abandoned",
      "pending",
    ]);

    // A payment Paystack still reports as in progress (e.g. M-Pesa awaiting the PIN) keeps waiting.
    const open = (await attemptsOf(row.id)).find((a) => a.status === "pending")!;
    fake.settle(open.reference, { status: "ongoing" });
    await expectCode(startCheckout(db, fake.client(), row, minutes(80)), "conflict");
  });

  it("confirms an abandoned checkout with Paystack before opening another, and records it if paid late", async () => {
    const { row, token } = await apply();
    const first = await startCheckout(db, fake.client(), row, minutes(1));
    await checkOwnPayment({ db, clientId: "z", now: minutes(40), paystack: fake.client() }, token);
    expect((await attemptsOf(row.id))[0].status).toBe("abandoned");

    // Paystack unreachable: no new checkout is made on the strength of a timeout.
    fake.failVerify = "network";
    await expectCode(startCheckout(db, fake.client(), row, minutes(41)), "unavailable");
    expect(await attemptsOf(row.id)).toHaveLength(1);

    // The old link was paid after all: it is recorded, and no second checkout is opened.
    fake.failVerify = null;
    fake.settle((await attemptsOf(row.id))[0].reference, { channel: "mobile_money" });
    expect(await startCheckout(db, fake.client(), row, minutes(42))).toEqual({ status: "paid" });
    expect((await attemptsOf(row.id)).map((a) => a.status)).toEqual(["succeeded"]);
    expect(first.status).toBe("redirect");
    expect(await db.select().from(payments).where(eq(payments.applicationId, row.id))).toHaveLength(
      1,
    );
  });

  it("keeps checking abandoned checkouts on schedule, so a late payment is found without a webhook", async () => {
    const { row, token } = await apply();
    await startCheckout(db, fake.client(), row, minutes(1));
    await checkOwnPayment({ db, clientId: "z", now: minutes(40), paystack: fake.client() }, token);
    const [abandoned] = await attemptsOf(row.id);
    expect(abandoned.status).toBe("abandoned");
    expect(abandoned.nextCheckAt).not.toBeNull();

    fake.settle(abandoned.reference);
    await verifyDueAttempts(db, fake.client(), minutes(300));
    expect((await attemptsOf(row.id))[0].status).toBe("succeeded");
    const [obligation] = await db
      .select()
      .from(feeObligations)
      .where(eq(feeObligations.applicationId, row.id));
    expect(obligation.status).toBe("settled");

    // Past the give-up time an unpaid abandoned checkout is no longer checked.
    const other = await apply();
    await startCheckout(db, fake.client(), other.row, minutes(1));
    await verifyAttempt(db, fake.client(), (await attemptsOf(other.row.id))[0], minutes(49 * 60));
    expect((await attemptsOf(other.row.id))[0]).toMatchObject({
      status: "abandoned",
      nextCheckAt: null,
    });
  });

  it("refuses an unexpected checkout address and keeps the attempt for verification", async () => {
    const { row } = await apply();
    fake.checkoutHost = "pay.evil.test";
    await expectCode(startCheckout(db, fake.client(), row, minutes(1)), "unavailable");
    expect((await attemptsOf(row.id))[0]).toMatchObject({ status: "unknown", checkoutUrl: null });
  });

  it("records a late success on an old attempt without allocating it twice", async () => {
    const { row } = await apply();
    const first = await checkout(row);
    // The first checkout is reported failed, the applicant pays through a second one...
    fake.settle(first.attempt.reference, { status: "failed" });
    await verifyAttempt(db, fake.client(), first.attempt, minutes(2));
    const second = await checkout(row, minutes(3));
    fake.settle(second.attempt.reference);
    expect(await verifyAttempt(db, fake.client(), second.attempt, minutes(4))).toBe("succeeded");
    // ...then the first one turns out to have gone through as well.
    fake.settle(first.attempt.reference);
    const [stale] = (await attemptsOf(row.id)).filter((a) => a.id === first.attempt.id);
    expect(await verifyAttempt(db, fake.client(), stale, minutes(5))).toBe("succeeded");
    const recorded = await db.select().from(payments).where(eq(payments.applicationId, row.id));
    expect(recorded).toHaveLength(2);
    const allocated = await db.select().from(paymentAllocations);
    expect(allocated.reduce((sum, a) => sum + a.amountMinor, 0)).toBe(FEE);
    expect((await issuesOf(row.id)).map((i) => i.kind)).toEqual(["duplicate_success"]);
    // Verifying again changes nothing.
    const [done] = (await attemptsOf(row.id)).filter((a) => a.id === first.attempt.id);
    await verifyAttempt(db, fake.client(), done, minutes(6));
    expect(await db.select().from(payments).where(eq(payments.applicationId, row.id))).toHaveLength(
      2,
    );
  });

  it("lapses unpaid applications after the window, but never while a payment is unresolved", async () => {
    const unpaid = await apply();
    const paying = await apply();
    const { attempt } = await checkout(paying.row);
    const after = new Date(during.getTime() + 25 * 3_600_000);

    // Paystack unreachable: the paying application is left alone.
    fake.failVerify = "network";
    expect(await lapseUnpaidApplications(db, fake.client(), after)).toBe(1);
    const status = async (id: string) =>
      (await db.select().from(applications).where(eq(applications.id, id)))[0].status;
    expect(await status(unpaid.row.id)).toBe("lapsed");
    expect((await registration(unpaid.row.id)).status).toBe("cancelled");
    expect(await status(paying.row.id)).toBe("submitted");

    // It was paid after all: recorded, and the application is not lapsed.
    fake.failVerify = null;
    fake.settle(attempt.reference);
    expect(await lapseUnpaidApplications(db, fake.client(), after)).toBe(0);
    expect(await status(paying.row.id)).toBe("submitted");
    expect((await registration(paying.row.id)).status).toBe("settled");

    // The lapsed applicant cannot pay, and may apply again with the same email.
    await expectCode(startCheckout(db, fake.client(), unpaid.row, after), "conflict");
    const audit = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "application.lapsed"));
    expect(audit).toHaveLength(1);
  });

  it("keeps money that arrives after an application lapsed, with an issue for staff", async () => {
    const { row } = await apply();
    const { attempt } = await checkout(row);
    // Checkout abandoned, application lapses...
    fake.settle(attempt.reference, { status: "abandoned" });
    await verifyAttempt(db, fake.client(), attempt, new Date(during.getTime() + 49 * 3_600_000));
    expect(
      await lapseUnpaidApplications(db, fake.client(), new Date(during.getTime() + 49 * 3_600_000)),
    ).toBe(1);
    // ...then the payment completes after all (reported by webhook).
    fake.settle(attempt.reference);
    const hook = fake.webhook(attempt.reference);
    const event = await storeEvent(db, JSON.parse(hook.body), Buffer.from(hook.body));
    expect(event).not.toBeNull();
    expect(await storeEvent(db, JSON.parse(hook.body), Buffer.from(hook.body))).toBeNull();
    await processPendingEvents(db, fake.client(), new Date(during.getTime() + 50 * 3_600_000));
    const recorded = await db.select().from(payments).where(eq(payments.applicationId, row.id));
    expect(recorded).toHaveLength(1);
    expect(await db.select().from(paymentAllocations)).toEqual([]);
    const [issue] = await issuesOf(row.id);
    expect(issue).toMatchObject({ kind: "paid_after_close", paymentId: recorded[0].id });
    const [stored] = await db.select().from(paymentProviderEvents);
    expect(stored.processedAt).not.toBeNull();

    // Staff record what they did; the issue cannot be resolved twice or changed.
    await expectCode(
      resolveReconciliationIssue(admin, { issueId: issue.id, outcome: "acknowledged", note: "" }),
      "validation_failed",
    );
    // Only the outcomes that apply to the kind are accepted.
    await expectCode(
      resolveReconciliationIssue(admin, {
        issueId: issue.id,
        outcome: "payment_reopened",
        note: "Wrong outcome for this kind",
      }),
      "validation_failed",
    );
    await resolveReconciliationIssue(admin, {
      issueId: issue.id,
      outcome: "acknowledged",
      note: "Applicant contacted; refund to be decided.",
    });
    await expectCode(
      resolveReconciliationIssue(admin, {
        issueId: issue.id,
        outcome: "acknowledged",
        note: "Again",
      }),
      "invalid_transition",
    );
  });

  it("lets a started checkout complete when staff suspend the intake, but starts no new ones", async () => {
    const started = await apply();
    const waiting = await apply();
    const { attempt } = await checkout(started.row);
    await suspendIntake(admin, setup.intake.id);
    await expectCode(startCheckout(db, fake.client(), waiting.row, minutes(2)), "conflict");
    fake.settle(attempt.reference);
    expect(await verifyAttempt(db, fake.client(), attempt, minutes(3))).toBe("succeeded");
    expect((await registration(started.row.id)).status).toBe("settled");
    expect((await issuesOf(started.row.id)).map((i) => i.kind)).toEqual(["paid_after_close"]);
  });

  it("refuses to start payment once the payment window has ended", async () => {
    const { row } = await apply();
    await expectCode(
      startCheckout(db, fake.client(), row, new Date(during.getTime() + 25 * 3_600_000)),
      "conflict",
    );
    expect(fake.requests).toEqual([]);
  });

  it("pauses or lacks online payment without hiding the intake", async () => {
    const { row, token } = await apply();
    await updateSetting(admin, "payments.checkoutPaused", true);
    await expectCode(startCheckout(db, fake.client(), row, minutes(1)), "unavailable");
    await expectCode(startCheckout(db, null, row, minutes(1)), "unavailable");
    expect(fake.requests).toEqual([]);
    const view = await getOwnApplication(
      { db, clientId: "z", now: minutes(1), paystack: fake.client() },
      token,
    );
    expect(view.payment).toMatchObject({ state: "unpaid", canPay: false, unavailable: true });
    expect((await listPublicIntakes(db, { now: during })).map((i) => i.slug)).toContain(
      "eastleigh-intake",
    );
    await updateSetting(admin, "payments.checkoutPaused", false);
    // Payment initiation is rate-limited per client.
    await updateSetting(admin, "rateLimits.paymentSubmissions", { limit: 1, windowMinutes: 60 });
    const ctx = { db, clientId: "203.0.113.99", now: minutes(1), paystack: fake.client() };
    await startOwnPayment(ctx, token);
    await expectCode(startOwnPayment(ctx, token), "rate_limited");
  });

  it("verifies due attempts in the background with backoff", async () => {
    const { row } = await apply();
    const { attempt } = await checkout(row);
    expect(await verifyDueAttempts(db, fake.client(), minutes(2))).toBe(0); // not due yet
    expect(await verifyDueAttempts(db, fake.client(), minutes(7))).toBe(1);
    const [checked] = await attemptsOf(row.id);
    expect(checked).toMatchObject({ status: "pending", checkCount: 1 });
    expect(checked.nextCheckAt!.getTime()).toBeGreaterThan(minutes(7).getTime());
    fake.settle(attempt.reference);
    expect(await verifyDueAttempts(db, fake.client(), minutes(60))).toBe(1);
    expect((await attemptsOf(row.id))[0].status).toBe("succeeded");
  });

  it("protects attempts, events and issues in the database", async () => {
    const { row } = await apply();
    const { attempt } = await checkout(row);
    const rejects = (q: Promise<unknown>) => expect(q).rejects.toThrow();
    await rejects(
      db.update(paymentAttempts).set({ amountMinor: 1 }).where(eq(paymentAttempts.id, attempt.id)),
    );
    await rejects(db.delete(paymentAttempts).where(eq(paymentAttempts.id, attempt.id)));
    fake.settle(attempt.reference);
    await verifyAttempt(db, fake.client(), attempt, minutes(2));
    await rejects(
      db
        .update(paymentAttempts)
        .set({ status: "failed" })
        .where(eq(paymentAttempts.id, attempt.id)),
    );
    const [payment] = await db.select().from(payments).where(eq(payments.applicationId, row.id));
    await rejects(
      db.update(payments).set({ providerTransactionId: "999" }).where(eq(payments.id, payment.id)),
    );
    // A provider payment must carry its provider details.
    await rejects(
      db.insert(payments).values({
        applicationId: row.id,
        amountMinor: 1,
        currency: "KES",
        method: "card",
        source: "provider",
        status: "confirmed",
      }),
    );
    // The real client refuses non-https Paystack addresses at configuration time only;
    // here we just check it builds with the fake configuration.
    expect(createPaystackClient(fake.config(), fake.fetch).mode).toBe("test");
  });
});
