import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import {
  applications,
  auditEvents,
  enrollments,
  feeObligations,
  paymentAllocations,
  paymentDisputes,
  paymentProviderEvents,
  paymentRefunds,
  payments,
  reconciliationIssues,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { publishIntake } from "@/modules/academy/intakes";
import { submitApplication } from "@/modules/admissions/public";
import { acceptApplication, getApplication } from "@/modules/admissions/review";
import { enrollApplicant } from "@/modules/enrollment/enrollments";
import { getApplicationBalance, reversePayment } from "@/modules/finance/payments";
import {
  checkApplicationRefunds,
  listApplicationRefunds,
  listReconciliationIssues,
  resolveReconciliationIssue,
} from "@/modules/payments/admin";
import {
  applicantPayment,
  lapseUnpaidApplications,
  startCheckout,
} from "@/modules/payments/online";
import { reconcileDisputes, reconcileRefunds } from "@/modules/payments/refunds";
import { processEvent, processPendingEvents, storeEvent } from "@/modules/payments/webhooks";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { expectCode } from "../support/expect";
import { FakePaystack, payRegistrationFee } from "../support/paystack";

/*
 * Refunds and disputes of online payments, with Paystack MOCKED
 * (FakePaystack, shaped after Paystack's documented Refund and Dispute APIs
 * and webhook payloads). The real reconciliation, allocation and database
 * guard code runs. Nothing here says anything about real Paystack
 * behaviour, which staging must confirm.
 */

const NOTICE = "test-notice-v1";
const FEE = 999_900;

describe("refunds and disputes (mocked Paystack)", () => {
  let db: Database;
  let admin: AdminContext;
  let fake: FakePaystack;
  let n = 0;

  async function paidApplication() {
    n++;
    const submitted = await submitApplication(
      { db, clientId: `198.51.100.${n}` },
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
    const reference = (await payRegistrationFee(db, row.id, fake, {}, new Date()))!;
    const [payment] = await db.select().from(payments).where(eq(payments.applicationId, row.id));
    return { row, reference, payment };
  }

  /* Delivers a signed webhook as the route does: verify, store, then process. */
  async function deliver(webhook: { body: string; headers: Record<string, string> }) {
    const client = fake.client();
    const raw = Buffer.from(webhook.body);
    expect(client.verifyWebhook(webhook.headers, raw)).toBe(true);
    const event = await storeEvent(db, JSON.parse(webhook.body), raw);
    if (event) await processEvent(db, client, event);
    return event;
  }

  const refundsOf = (paymentId: string) =>
    db.select().from(paymentRefunds).where(eq(paymentRefunds.paymentId, paymentId));
  const issuesOf = (applicationId: string) =>
    db
      .select()
      .from(reconciliationIssues)
      .where(eq(reconciliationIssues.applicationId, applicationId));
  const feeOf = async (applicationId: string) =>
    (
      await db.select().from(feeObligations).where(eq(feeObligations.applicationId, applicationId))
    )[0];
  const paymentOf = async (id: string) =>
    (await db.select().from(payments).where(eq(payments.id, id)))[0];
  const liveAllocations = (paymentId: string) =>
    db
      .select()
      .from(paymentAllocations)
      .where(
        and(eq(paymentAllocations.paymentId, paymentId), isNull(paymentAllocations.reversedAt)),
      );
  const audit = (action: string) =>
    db.select().from(auditEvents).where(eq(auditEvents.action, action));

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(admin);
    await publishIntake(admin, setup.intake.id);
    await updateSetting(admin, "applications.privacyNoticeVersion", NOTICE);
    await updateSetting(admin, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    fake = new FakePaystack();
  });

  it("matches refund webhooks in Paystack's live shape (refund id only) and in the documented shape", async () => {
    // Live shape, as staging received it: no transaction id or reference;
    // the payment is found by looking the refund up with Paystack.
    const live = await paidApplication();
    const pending = fake.refund(live.reference, { amount: 400_000 });
    await deliver(fake.refundWebhook(pending.id, "refund.pending", "live"));
    expect((await refundsOf(live.payment.id)).map((r) => [r.status, r.amountMinor])).toEqual([
      ["pending", 400_000],
    ]);
    fake.setRefundStatus(pending.id, "processed");
    await deliver(fake.refundWebhook(pending.id, "refund.processed", "live"));
    const [applied] = await refundsOf(live.payment.id);
    expect(applied.appliedAt).not.toBeNull();

    // Documented shape: matched by transaction reference.
    const documented = await paidApplication();
    const other = fake.refund(documented.reference, { amount: 1_000 });
    await deliver(fake.refundWebhook(other.id, "refund.pending", "documented"));
    expect(await refundsOf(documented.payment.id)).toHaveLength(1);

    // A refund id Paystack doesn't know records nothing and doesn't fail.
    const unknown = JSON.parse(fake.refundWebhook(other.id, "refund.pending", "live").body);
    unknown.data.id = 999_999_999;
    const event = await storeEvent(db, unknown, Buffer.from(JSON.stringify(unknown)));
    if (event) await processEvent(db, fake.client(), event);
    expect(await refundsOf(documented.payment.id)).toHaveLength(1);
  });

  it("follows a full refund from pending to processed, applying it once and flagging it for staff", async () => {
    const { row, reference, payment } = await paidApplication();
    expect((await feeOf(row.id)).status).toBe("settled");

    // Pending: recorded, but the money still counts as paid.
    const refund = fake.refund(reference);
    await deliver(fake.refundWebhook(refund.id));
    let [recorded] = await refundsOf(payment.id);
    expect(recorded).toMatchObject({ status: "pending", amountMinor: FEE, appliedAt: null });
    expect((await paymentOf(payment.id)).status).toBe("confirmed");
    expect((await feeOf(row.id)).status).toBe("settled");
    expect(await issuesOf(row.id)).toHaveLength(0);

    fake.setRefundStatus(refund.id, "processing");
    await deliver(fake.refundWebhook(refund.id));
    expect((await refundsOf(payment.id))[0].status).toBe("processing");

    // Processed: the payment is refunded, its allocation reversed (kept), and
    // the registration fee is owed again.
    fake.setRefundStatus(refund.id, "processed");
    await deliver(fake.refundWebhook(refund.id));
    [recorded] = await refundsOf(payment.id);
    expect(recorded.status).toBe("processed");
    expect(recorded.appliedAt).not.toBeNull();
    expect(await paymentOf(payment.id)).toMatchObject({ status: "refunded", amountMinor: FEE });
    expect(await liveAllocations(payment.id)).toHaveLength(0);
    const all = await db
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, payment.id));
    expect(all).toHaveLength(1);
    expect(all[0].reversedAt).not.toBeNull();
    expect((await feeOf(row.id)).status).toBe("outstanding");

    const balance = await getApplicationBalance(admin, row.id);
    expect(balance.totals.KES).toEqual({
      outstandingMinor: FEE,
      creditMinor: 0,
      refundedMinor: FEE,
    });

    const issues = await issuesOf(row.id);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      kind: "provider_reversed",
      status: "open",
      paymentId: payment.id,
      refundId: recorded.id,
    });
    expect(issues[0].details).toMatchObject({
      full: true,
      refund: { amountMinor: FEE, currency: "KES" },
      payment: { amountMinor: FEE, refundedMinor: FEE, status: "refunded" },
      reopenedObligations: [(await feeOf(row.id)).id],
      applicationStatus: "submitted",
      enrollments: [],
    });
    expect(await audit("payment.refunded")).toHaveLength(1);
    expect(await audit("payment_refund.recorded")).toHaveLength(1);
    expect(await audit("payment_refund.status_changed")).toHaveLength(2);

    // Nothing about the application changed; the applicant cannot pay again
    // until staff have dealt with the refund.
    const [after] = await db.select().from(applications).where(eq(applications.id, row.id));
    expect(after.status).toBe("submitted");
    expect(await applicantPayment(db, after, fake.client())).toMatchObject({
      state: "review",
      canPay: false,
    });
    await expectCode(startCheckout(db, fake.client(), after), "conflict");
    const refused = acceptApplication(admin, { applicationId: row.id });
    await expectCode(refused, "conflict");
    await refused.catch((e) => expect(e.details).toEqual({ reason: "registration_fee_unpaid" }));

    // Staff see the fee as needing review, not merely unpaid.
    expect((await getApplication(admin, row.id)).registrationFee?.state).toBe("review");

    // Once staff resolve the issue, the applicant may pay again.
    await resolveReconciliationIssue(admin, {
      issueId: issues[0].id,
      outcome: "payment_reopened",
      note: "Refunded at the applicant's request; they will pay again.",
    });
    expect(await applicantPayment(db, after, fake.client())).toMatchObject({
      state: "unpaid",
      canPay: true,
    });
    expect((await getApplication(admin, row.id)).registrationFee?.state).toBe("unpaid");
  });

  it("applies partial refunds by re-allocating what is left, and refuses one that exceeds the payment", async () => {
    const { row, reference, payment } = await paidApplication();
    const quarter = FEE / 4;

    const first = fake.refund(reference, { amount: quarter, status: "processed" });
    await deliver(fake.refundWebhook(first.id));
    expect((await paymentOf(payment.id)).status).toBe("confirmed");
    let live = await liveAllocations(payment.id);
    expect(live.map((a) => a.amountMinor)).toEqual([FEE - quarter]);
    expect((await feeOf(row.id)).status).toBe("outstanding");
    let balance = await getApplicationBalance(admin, row.id);
    expect(balance.totals.KES).toEqual({
      outstandingMinor: quarter,
      creditMinor: 0,
      refundedMinor: quarter,
    });

    const second = fake.refund(reference, { amount: quarter, status: "processed" });
    await deliver(fake.refundWebhook(second.id));
    live = await liveAllocations(payment.id);
    expect(live.map((a) => a.amountMinor)).toEqual([FEE - 2 * quarter]);
    balance = await getApplicationBalance(admin, row.id);
    expect(balance.totals.KES.refundedMinor).toBe(2 * quarter);

    // One issue per refund.
    const reversedIssues = (await issuesOf(row.id)).filter((i) => i.kind === "provider_reversed");
    expect(reversedIssues).toHaveLength(2);
    expect(reversedIssues.map((i) => i.details.full)).toEqual([false, false]);
    expect(await audit("payment.partially_refunded")).toHaveLength(2);

    // A report of more than is left is recorded but not applied.
    const tooMuch = fake.refund(reference, { amount: FEE, status: "processed" });
    await deliver(fake.refundWebhook(tooMuch.id));
    const rows = await refundsOf(payment.id);
    const unapplied = rows.find((r) => r.providerRefundId === String(tooMuch.id))!;
    expect(unapplied).toMatchObject({ status: "processed", appliedAt: null });
    expect((await issuesOf(row.id)).filter((i) => i.kind === "refund_unmatched")).toEqual([
      expect.objectContaining({
        refundId: unapplied.id,
        details: expect.objectContaining({ reason: "exceeds_payment" }),
      }),
    ]);
    expect((await liveAllocations(payment.id)).map((a) => a.amountMinor)).toEqual([
      FEE - 2 * quarter,
    ]);

    // A refund in another currency is not applied either.
    const otherCurrency = fake.refund(reference, {
      amount: 100,
      currency: "USD",
      status: "processed",
    });
    await deliver(fake.refundWebhook(otherCurrency.id));
    expect(
      (await issuesOf(row.id)).filter(
        (i) => i.kind === "refund_unmatched" && i.details.reason === "currency",
      ),
    ).toHaveLength(1);
  });

  it("raises an issue for a refund that fails or needs the customer's bank details, changing no money", async () => {
    const { row, reference, payment } = await paidApplication();

    const failing = fake.refund(reference);
    await deliver(fake.refundWebhook(failing.id));
    fake.setRefundStatus(failing.id, "failed");
    await deliver(fake.refundWebhook(failing.id));
    expect((await refundsOf(payment.id))[0]).toMatchObject({ status: "failed", appliedAt: null });
    expect((await paymentOf(payment.id)).status).toBe("confirmed");
    expect((await feeOf(row.id)).status).toBe("settled");

    const stuck = fake.refund(reference, { status: "needs-attention" });
    await deliver(fake.refundWebhook(stuck.id, "refund.needs-attention"));
    expect((await issuesOf(row.id)).map((i) => i.kind).sort()).toEqual([
      "refund_failed",
      "refund_needs_attention",
    ]);

    // After the bank details are given in Paystack, it completes.
    fake.setRefundStatus(stuck.id, "processing");
    await deliver(fake.refundWebhook(stuck.id));
    fake.setRefundStatus(stuck.id, "processed");
    await deliver(fake.refundWebhook(stuck.id));
    expect((await paymentOf(payment.id)).status).toBe("refunded");
    expect((await feeOf(row.id)).status).toBe("outstanding");
  });

  it("gives the same result for duplicate, late and out-of-order events", async () => {
    const { row, reference, payment } = await paidApplication();
    const refund = fake.refund(reference);
    const pendingEvent = fake.refundWebhook(refund.id, "refund.pending");
    fake.setRefundStatus(refund.id, "processed");
    const processedEvent = fake.refundWebhook(refund.id, "refund.processed");

    // Processed arrives first, twice (stored once, looked up again); the
    // earlier "pending" arrives last.
    const stored = await deliver(processedEvent);
    expect((await deliver(processedEvent))?.id).toBe(stored?.id);
    await deliver(pendingEvent);
    await deliver(fake.refundWebhook(refund.id, "refund.processed"));

    const rows = await refundsOf(payment.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("processed");
    expect(await db.select().from(paymentProviderEvents)).toHaveLength(2);
    expect(await audit("payment.refunded")).toHaveLength(1);
    expect((await issuesOf(row.id)).filter((i) => i.kind === "provider_reversed")).toHaveLength(1);
    expect((await feeOf(row.id)).status).toBe("outstanding");

    // Stored events keep no customer details.
    const events = await db.select().from(paymentProviderEvents);
    expect(JSON.stringify(events)).not.toMatch(/amina|Amina|Hassan|example\.test/);
  });

  it("retries an event whose lookup failed, and finds refunds no webhook announced", async () => {
    const { row, reference, payment } = await paidApplication();
    const refund = fake.refund(reference, { status: "processed" });

    // Paystack is unreachable when the webhook arrives: the event stays unprocessed.
    fake.failLookups = "server";
    const client = fake.client();
    const webhook = fake.refundWebhook(refund.id);
    const event = (await storeEvent(db, JSON.parse(webhook.body), Buffer.from(webhook.body)))!;
    await expect(processEvent(db, client, event)).rejects.toThrow();
    expect(await refundsOf(payment.id)).toHaveLength(0);
    const [failed] = await db
      .select()
      .from(paymentProviderEvents)
      .where(eq(paymentProviderEvents.id, event.id));
    expect(failed).toMatchObject({ processedAt: null, attempts: 1 });

    // The scheduled retry succeeds once Paystack answers.
    fake.failLookups = null;
    expect(await processPendingEvents(db, client)).toBe(1);
    expect((await paymentOf(payment.id)).status).toBe("refunded");

    // A dashboard refund that sent no webhook is found by the sweep, and an
    // open refund is checked again once due.
    const other = await paidApplication();
    const silent = fake.refund(other.reference, { amount: 1000, status: "processing" });
    const now = new Date();
    expect(await reconcileRefunds(db, client, now)).toBeGreaterThan(0);
    expect((await refundsOf(other.payment.id))[0].status).toBe("processing");
    fake.setRefundStatus(silent.id, "processed");
    await reconcileRefunds(db, client, new Date(now.getTime() + 11 * 60_000));
    expect((await refundsOf(other.payment.id))[0]).toMatchObject({ status: "processed" });
    expect((await refundsOf(other.payment.id))[0].appliedAt).not.toBeNull();
    expect((await getApplicationBalance(admin, other.row.id)).totals.KES.refundedMinor).toBe(1000);
    expect(row.id).not.toBe(other.row.id);
  });

  it("ignores refunds and disputes of transactions that are not ours or not in our mode", async () => {
    const { reference, payment } = await paidApplication();
    const live = new FakePaystack("live");
    live.transactions.set(reference, { ...fake.transactions.get(reference)!, domain: "live" });
    const foreign = live.refund(reference, { status: "processed" });
    // Our test-mode server asks the test-mode fake, which knows no such refund.
    await deliver({ ...live.refundWebhook(foreign.id) });
    expect(await refundsOf(payment.id)).toHaveLength(0);

    const strangers = await storeEvent(
      db,
      { event: "refund.processed", data: { transaction_reference: "NOT-OURS-123" } },
      Buffer.from("x"),
    );
    await processEvent(db, fake.client(), strangers!);
    expect(await db.select().from(paymentRefunds)).toHaveLength(0);
  });

  it("records disputes, flags them, and applies money returned through a lost dispute", async () => {
    const { row, reference, payment } = await paidApplication();
    await acceptApplication(admin, { applicationId: row.id });
    const enrolment = await enrollApplicant(admin, { applicationId: row.id });

    const dispute = fake.dispute(reference);
    await deliver(fake.disputeWebhook(dispute.id, "charge.dispute.create"));
    const [recorded] = await db
      .select()
      .from(paymentDisputes)
      .where(eq(paymentDisputes.paymentId, payment.id));
    expect(recorded).toMatchObject({
      status: "awaiting-merchant-feedback",
      resolvedAt: null,
      providerDisputeId: String(dispute.id),
    });
    let issues = await issuesOf(row.id);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "dispute_opened", disputeId: recorded.id });
    expect(issues[0].details).toMatchObject({
      applicationStatus: "accepted",
      enrollments: [{ id: enrolment.id, status: "active" }],
    });
    // A dispute alone changes no money.
    expect((await feeOf(row.id)).status).toBe("settled");

    // Reminders change nothing new.
    await deliver(fake.disputeWebhook(dispute.id, "charge.dispute.remind"));
    expect(await issuesOf(row.id)).toHaveLength(1);

    // Lost: Paystack resolves it and refunds the customer.
    Object.assign(fake.disputes.get(dispute.id)!, {
      status: "resolved",
      resolution: "merchant-accepted",
      refund_amount: FEE,
      resolvedAt: new Date().toISOString(),
    });
    fake.refund(reference, { status: "processed", dispute: dispute.id });
    await deliver(fake.disputeWebhook(dispute.id, "charge.dispute.resolve"));

    issues = await issuesOf(row.id);
    expect(issues.map((i) => i.kind).sort()).toEqual([
      "dispute_opened",
      "dispute_resolved",
      "provider_reversed",
    ]);
    expect((await paymentOf(payment.id)).status).toBe("refunded");
    const [refund] = await refundsOf(payment.id);
    expect(refund.providerDisputeId).toBe(String(dispute.id));

    // The accepted application and active enrolment are untouched: staff decide.
    const [application] = await db.select().from(applications).where(eq(applications.id, row.id));
    expect(application.status).toBe("accepted");
    const [enrolled] = await db.select().from(enrollments).where(eq(enrollments.id, enrolment.id));
    expect(enrolled.status).toBe("active");
    expect(issues.find((i) => i.kind === "provider_reversed")!.details).toMatchObject({
      applicationStatus: "accepted",
      enrollments: [{ status: "active" }],
    });
  });

  it("finds disputes no webhook announced, and checks open ones again", async () => {
    const { row, reference, payment } = await paidApplication();
    const dispute = fake.dispute(reference);
    const client = fake.client();
    const now = new Date();
    expect(await reconcileDisputes(db, client, now)).toBe(1);
    expect((await issuesOf(row.id)).map((i) => i.kind)).toEqual(["dispute_opened"]);

    Object.assign(fake.disputes.get(dispute.id)!, {
      status: "resolved",
      resolution: "declined",
      resolvedAt: new Date().toISOString(),
    });
    await reconcileDisputes(db, client, new Date(now.getTime() + 11 * 60_000));
    const [recorded] = await db
      .select()
      .from(paymentDisputes)
      .where(eq(paymentDisputes.paymentId, payment.id));
    expect(recorded).toMatchObject({ status: "resolved", resolution: "declined" });
    expect(recorded.resolvedAt).not.toBeNull();
    expect((await issuesOf(row.id)).map((i) => i.kind).sort()).toEqual([
      "dispute_opened",
      "dispute_resolved",
    ]);
    // Declined (won): nothing was refunded.
    expect((await feeOf(row.id)).status).toBe("settled");
  });

  it("never lapses an application because its fee was refunded", async () => {
    const { row, reference } = await paidApplication();
    const refund = fake.refund(reference, { status: "processed" });
    await deliver(fake.refundWebhook(refund.id));
    expect((await feeOf(row.id)).status).toBe("outstanding");
    const muchLater = new Date(Date.now() + 30 * 86_400_000);
    expect(await lapseUnpaidApplications(db, fake.client(), muchLater)).toBe(0);
    const [after] = await db.select().from(applications).where(eq(applications.id, row.id));
    expect(after.status).toBe("submitted");
  });

  it("gives staff refund and dispute details and a read-only Paystack check, with permissions", async () => {
    const { row, reference, payment } = await paidApplication();
    fake.refund(reference, { amount: 5000, status: "processing" });
    fake.dispute(reference);

    const checked = await checkApplicationRefunds(admin, fake.client(), row.id);
    expect(checked).toEqual({ id: row.id, payments: 1, refunds: 1, disputes: 0 });
    const listed = await listApplicationRefunds(admin, row.id);
    expect(listed.refunds).toEqual([
      expect.objectContaining({ amountMinor: 5000, status: "processing", appliedAt: null }),
    ]);
    expect(await audit("application.payments_checked")).toHaveLength(1);
    // The check never asks Paystack to create anything.
    expect(fake.requests.filter((r) => r.method !== "GET" && r.path.startsWith("/refund"))).toEqual(
      [],
    );

    const issues = await listReconciliationIssues(admin, {});
    expect(issues.every((i) => "refundId" in i && "disputeId" in i)).toBe(true);

    const reader = { db, actor: (await signInAdmin(db, ["academy.applications.read"])).actor };
    await expectCode(checkApplicationRefunds(reader, fake.client(), row.id), "forbidden");
    await expectCode(listApplicationRefunds(reader, row.id), "forbidden");

    // Paystack unreachable: reported, nothing changed.
    fake.failLookups = "network";
    await expectCode(checkApplicationRefunds(admin, fake.client(), row.id), "unavailable");
    fake.failLookups = null;
    // A server in another mode does not check test-mode payments.
    await expectCode(
      checkApplicationRefunds(admin, new FakePaystack("live").client(), row.id),
      "conflict",
    );
    await expectCode(checkApplicationRefunds(admin, null, row.id), "unavailable");
    expect(payment.provider).toBe("paystack");
  });

  it("still lets staff reverse a partly refunded payment, and never a refunded one", async () => {
    const first = await paidApplication();
    const part = fake.refund(first.reference, { amount: 1000, status: "processed" });
    await deliver(fake.refundWebhook(part.id));
    await reversePayment(admin, { paymentId: first.payment.id, reason: "Recorded twice" });
    expect((await paymentOf(first.payment.id)).status).toBe("reversed");
    expect(await liveAllocations(first.payment.id)).toHaveLength(0);

    const second = await paidApplication();
    const whole = fake.refund(second.reference, { status: "processed" });
    await deliver(fake.refundWebhook(whole.id));
    await expectCode(reversePayment(admin, { paymentId: second.payment.id }), "invalid_transition");
  });

  it("protects refunds, disputes and refunded payments in the database", async () => {
    const { reference, payment } = await paidApplication();
    const refund = fake.refund(reference, { status: "processed" });
    await deliver(fake.refundWebhook(refund.id));
    const [row] = await refundsOf(payment.id);

    await expect(db.delete(paymentRefunds).where(eq(paymentRefunds.id, row.id))).rejects.toThrow();
    await expect(
      db.update(paymentRefunds).set({ amountMinor: 1 }).where(eq(paymentRefunds.id, row.id)),
    ).rejects.toThrow();
    await expect(
      db.update(paymentRefunds).set({ status: "pending" }).where(eq(paymentRefunds.id, row.id)),
    ).rejects.toThrow();
    await expect(
      db.update(paymentRefunds).set({ appliedAt: null }).where(eq(paymentRefunds.id, row.id)),
    ).rejects.toThrow();
    // More refunds than the payment can be applied only by bypassing the
    // service, and the database refuses that too.
    await expect(
      db.insert(paymentRefunds).values({
        paymentId: payment.id,
        provider: "paystack",
        providerRefundId: "manual-1",
        amountMinor: 1,
        currency: "KES",
        status: "processed",
        providerStatus: "processed",
        appliedAt: new Date(),
        lastCheckedAt: new Date(),
      }),
    ).rejects.toThrow();
    // An unprocessed refund cannot be applied.
    await expect(
      db.insert(paymentRefunds).values({
        paymentId: payment.id,
        provider: "paystack",
        providerRefundId: "manual-2",
        amountMinor: 1,
        currency: "KES",
        status: "pending",
        providerStatus: "pending",
        appliedAt: new Date(),
        lastCheckedAt: new Date(),
      }),
    ).rejects.toThrow();
    // A refunded payment is final.
    await expect(
      db.update(payments).set({ status: "confirmed" }).where(eq(payments.id, payment.id)),
    ).rejects.toThrow();

    const other = await paidApplication();
    // "refunded" needs refunds covering the whole payment.
    await expect(
      db.update(payments).set({ status: "refunded" }).where(eq(payments.id, other.payment.id)),
    ).rejects.toThrow();

    const dispute = fake.dispute(other.reference);
    await deliver(fake.disputeWebhook(dispute.id));
    const [disputeRow] = await db.select().from(paymentDisputes);
    await expect(
      db.delete(paymentDisputes).where(eq(paymentDisputes.id, disputeRow.id)),
    ).rejects.toThrow();
    await expect(
      db
        .update(paymentDisputes)
        .set({ paymentId: payment.id })
        .where(eq(paymentDisputes.id, disputeRow.id)),
    ).rejects.toThrow();
  });
});
