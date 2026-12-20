import { randomUUID } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import {
  applications,
  auditEvents,
  enrollments,
  feeObligations,
  paymentAllocations,
  paymentAttempts,
  paymentDisputes,
  paymentProviderEvents,
  paymentRefunds,
  paymentReopenings,
  payments,
  reconciliationIssues,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { setFee } from "@/modules/academy/fees";
import { publishIntake } from "@/modules/academy/intakes";
import { applicantView, submitApplication } from "@/modules/admissions/public";
import { acceptApplication, getApplication } from "@/modules/admissions/review";
import { enrollApplicant } from "@/modules/enrollment/enrollments";
import { allocatePayment } from "@/modules/finance/obligations";
import {
  allocateUnallocatedPayment,
  getApplicationBalance,
  reversePayment,
  waiveObligation,
} from "@/modules/finance/payments";
import {
  listApplicationRefunds,
  listReconciliationIssues,
  reopenApplicationPayment,
  resolveReconciliationIssue,
} from "@/modules/payments/admin";
import { reconcileDisputes } from "@/modules/payments/refunds";
import {
  applicantPayment,
  lapseUnpaidApplications,
  startCheckout,
  verifyAttempt,
} from "@/modules/payments/online";
import type { PaystackVerifier } from "@/modules/payments/paystack";
import { processEvent, storeEvent } from "@/modules/payments/webhooks";
import { updateSetting } from "@/modules/settings/settings";
import { loggableError, safeErrorText } from "@/shared/safe-error";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { expectCode } from "../support/expect";
import { FakePaystack, payRegistrationFee } from "../support/paystack";

/*
 * The financial review of refunds and disputes (Paystack MOCKED, real
 * allocation, reconciliation and database guard code): staff reversal after
 * a partial refund, which fee a partial refund comes out of, disputes and
 * chargebacks, the audited resolution workflow, how an applicant pays
 * again, lapsing after a refund, the staff money view, and sanitised
 * webhook errors.
 */

const NOTICE = "test-notice-v1";
const FEE = 999_900;
const TUITION = 499_950;
const HOUR = 3_600_000;

describe("refund and dispute review (mocked Paystack)", () => {
  let db: Database;
  let admin: AdminContext;
  let fake: FakePaystack;
  let setup: Awaited<ReturnType<typeof configureEastleigh>>;
  let n = 0;

  async function apply() {
    n++;
    const submitted = await submitApplication(
      { db, clientId: `203.0.113.${n}` },
      {
        submissionKey: randomUUID(),
        intakeSlug: "eastleigh-intake",
        programmeSlug: "beauty-training-programme",
        fullName: "Amina Hassan",
        phone: `0712 000 ${String(300 + n)}`,
        email: `review${n}@example.test`,
        privacyNoticeVersion: NOTICE,
        privacyAcknowledged: true,
      },
    );
    const [row] = await db
      .select()
      .from(applications)
      .where(eq(applications.reference, submitted.reference));
    return row;
  }

  async function paidApplication() {
    const row = await apply();
    const reference = (await payRegistrationFee(db, row.id, fake, {}, new Date()))!;
    const [payment] = await db.select().from(payments).where(eq(payments.applicationId, row.id));
    return { row, reference, payment };
  }

  /* Two successful checkouts for one fee: the second payment is unallocated money. */
  async function paidTwice() {
    const row = await apply();
    const client = fake.client();
    const at = (m: number) => new Date(row.submittedAt.getTime() + m * 60_000);
    const pending = async () =>
      (
        await db.select().from(paymentAttempts).where(eq(paymentAttempts.applicationId, row.id))
      ).find((a) => a.status === "pending")!;
    await startCheckout(db, client, row, at(1));
    const first = await pending();
    fake.settle(first.reference, { status: "failed" });
    await verifyAttempt(db, client, first, at(2));
    await startCheckout(db, client, row, at(3));
    const second = await pending();
    fake.settle(second.reference);
    await verifyAttempt(db, client, second, at(4));
    fake.settle(first.reference);
    const [stale] = await db.select().from(paymentAttempts).where(eq(paymentAttempts.id, first.id));
    await verifyAttempt(db, client, stale, at(5));
    const all = await db.select().from(payments).where(eq(payments.applicationId, row.id));
    const allocatedTo = async (id: string) =>
      (await liveAllocations(id)).reduce((s, a) => s + a.amountMinor, 0);
    const a = all.find((p) => p.providerReference === second.reference)!;
    const b = all.find((p) => p.providerReference === first.reference)!;
    expect(await allocatedTo(a.id)).toBe(FEE);
    expect(await allocatedTo(b.id)).toBe(0);
    return { row, a, b, aRef: second.reference, bRef: first.reference };
  }

  async function deliver(webhook: { body: string; headers: Record<string, string> }) {
    const client = fake.client();
    const raw = Buffer.from(webhook.body);
    const event = await storeEvent(db, JSON.parse(webhook.body), raw);
    if (event) await processEvent(db, client, event);
    return event;
  }

  const issuesOf = (applicationId: string) =>
    db
      .select()
      .from(reconciliationIssues)
      .where(eq(reconciliationIssues.applicationId, applicationId));
  const openIssue = async (applicationId: string, kind: string) =>
    (await issuesOf(applicationId)).find((i) => i.kind === kind && i.status === "open")!;
  const fees = (applicationId: string) =>
    db.select().from(feeObligations).where(eq(feeObligations.applicationId, applicationId));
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
  const reload = async (id: string) =>
    (await db.select().from(applications).where(eq(applications.id, id)))[0];

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    setup = await configureEastleigh(admin);
    await setFee(admin, { intakeId: setup.intake.id, kind: "tuition", amount: "4,999.50" });
    await publishIntake(admin, setup.intake.id);
    await updateSetting(admin, "applications.privacyNoticeVersion", NOTICE);
    await updateSetting(admin, "applications.privacyNoticeUrl", "https://academy.example.test/p");
    fake = new FakePaystack();
  });

  it("1. reverses only what a partial refund left, and never takes the refunded part twice", async () => {
    const { row, reference, payment } = await paidApplication();
    const quarter = FEE / 4;
    await deliver(
      fake.refundWebhook(fake.refund(reference, { amount: quarter, status: "processed" }).id),
    );
    expect((await getApplicationBalance(admin, row.id)).totals.KES).toEqual({
      outstandingMinor: quarter,
      creditMinor: 0,
      refundedMinor: quarter,
    });

    await reversePayment(admin, { paymentId: payment.id, reason: "Chargeback taken by the bank" });
    const [reversal] = await audit("payment.reversed");
    expect(reversal.data).toMatchObject({
      amountMinor: FEE,
      refundedMinor: quarter,
      reversedMinor: FEE - quarter,
      reversedAllocations: 1,
    });
    // Owed once in full; nothing counted twice, nothing negative.
    let balance = await getApplicationBalance(admin, row.id);
    expect(balance.totals.KES).toEqual({
      outstandingMinor: FEE,
      creditMinor: 0,
      refundedMinor: quarter,
    });
    expect(balance.obligations[0]).toMatchObject({ paidMinor: 0, outstandingMinor: FEE });

    // A refund completing after the reversal is recorded, changes no balance
    // and makes no allocation.
    await deliver(
      fake.refundWebhook(fake.refund(reference, { amount: quarter, status: "processed" }).id),
    );
    balance = await getApplicationBalance(admin, row.id);
    expect(balance.totals.KES).toEqual({
      outstandingMinor: FEE,
      creditMinor: 0,
      refundedMinor: 2 * quarter,
    });
    expect(await liveAllocations(payment.id)).toHaveLength(0);
    expect((await paymentOf(payment.id)).status).toBe("reversed");
    // Even refunds reaching the whole amount leave a reversed payment reversed.
    await deliver(
      fake.refundWebhook(fake.refund(reference, { amount: 2 * quarter, status: "processed" }).id),
    );
    expect((await paymentOf(payment.id)).status).toBe("reversed");
    expect((await getApplicationBalance(admin, row.id)).totals.KES.outstandingMinor).toBe(FEE);
    // And it cannot be reversed again.
    await expectCode(reversePayment(admin, { paymentId: payment.id }), "invalid_transition");
  });

  it("2. takes a partial refund from unallocated money first, then from that payment's own allocation, never moving money between fees", async () => {
    const { row, a, b, aRef, bRef } = await paidTwice();
    await acceptApplication(admin, { applicationId: row.id });
    const tuition = (await fees(row.id)).find((f) => f.kind === "tuition")!;
    const registration = (await fees(row.id)).find((f) => f.kind === "registration")!;
    // The duplicate's money is allocated to tuition (registration was already paid by A).
    await db.transaction((tx) => allocatePayment(tx, b.id));
    const [aAllocation] = await liveAllocations(a.id);
    expect((await liveAllocations(b.id)).map((x) => [x.obligationId, x.amountMinor])).toEqual([
      [tuition.id, TUITION],
    ]);

    // B: 300,000 refunded; B still holds 499,950 unallocated, so no fee changes.
    await deliver(
      fake.refundWebhook(fake.refund(bRef, { amount: 300_000, status: "processed" }).id),
    );
    expect((await liveAllocations(b.id)).map((x) => x.amountMinor)).toEqual([TUITION]);
    expect((await fees(row.id)).map((f) => f.status).sort()).toEqual(["settled", "settled"]);
    let issue = (await issuesOf(row.id)).find((i) => i.kind === "provider_reversed")!;
    expect(issue.details).toMatchObject({ creditUsedMinor: 300_000, allocationChanges: [] });

    // B: 400,000 more: 199,950 unallocated, then 200,050 off B's tuition allocation.
    await deliver(
      fake.refundWebhook(fake.refund(bRef, { amount: 400_000, status: "processed" }).id),
    );
    const issues = (await issuesOf(row.id)).filter((i) => i.kind === "provider_reversed");
    issue = issues.find(
      (i) => (i.details as { creditUsedMinor: number }).creditUsedMinor === 199_950,
    )!;
    expect(issue.details).toMatchObject({
      allocationChanges: [
        {
          obligationId: tuition.id,
          kind: "tuition",
          fromMinor: TUITION,
          toMinor: TUITION - 200_050,
          reopened: true,
        },
      ],
    });
    expect((await liveAllocations(b.id)).map((x) => x.amountMinor)).toEqual([TUITION - 200_050]);
    // A's registration allocation is the same row, untouched.
    expect((await liveAllocations(a.id)).map((x) => x.id)).toEqual([aAllocation.id]);
    expect((await fees(row.id)).find((f) => f.id === registration.id)!.status).toBe("settled");
    expect((await fees(row.id)).find((f) => f.id === tuition.id)!.status).toBe("outstanding");
    expect((await getApplicationBalance(admin, row.id)).totals.KES).toEqual({
      outstandingMinor: 200_050,
      creditMinor: 0,
      refundedMinor: 700_000,
    });

    // A partial refund of A comes off A's registration allocation only.
    await deliver(
      fake.refundWebhook(fake.refund(aRef, { amount: 100_000, status: "processed" }).id),
    );
    expect((await liveAllocations(a.id)).map((x) => [x.obligationId, x.amountMinor])).toEqual([
      [registration.id, FEE - 100_000],
    ]);
    expect((await liveAllocations(b.id)).map((x) => x.amountMinor)).toEqual([TUITION - 200_050]);
    const balance = await getApplicationBalance(admin, row.id);
    expect(balance.totals.KES).toEqual({
      outstandingMinor: 300_050,
      creditMinor: 0,
      refundedMinor: 800_000,
    });
    // History is kept: every replaced allocation is still there, reversed.
    const allOfB = await db
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, b.id));
    expect(allOfB).toHaveLength(2);
  });

  it("3. disputes change no balance; a lost dispute's refund is applied once, within what is left of the payment", async () => {
    const { row, reference, payment } = await paidApplication();
    await acceptApplication(admin, { applicationId: row.id });
    const enrolment = await enrollApplicant(admin, { applicationId: row.id });
    const before = (await getApplicationBalance(admin, row.id)).totals;

    // A partial refund first (applicant asked for part back).
    await deliver(
      fake.refundWebhook(fake.refund(reference, { amount: 200_000, status: "processed" }).id),
    );

    // Then a chargeback for the whole amount: opening it changes nothing.
    const dispute = fake.dispute(reference);
    await deliver(fake.disputeWebhook(dispute.id));
    const afterRefund = (await getApplicationBalance(admin, row.id)).totals;
    expect(afterRefund.KES.refundedMinor).toBe(200_000);
    expect(before.KES.refundedMinor).toBe(0);

    // Lost: Paystack refunds the full transaction amount, more than is left.
    Object.assign(fake.disputes.get(dispute.id)!, {
      status: "resolved",
      resolution: "merchant-accepted",
      refund_amount: FEE,
      resolvedAt: new Date().toISOString(),
    });
    fake.refund(reference, { status: "processed", dispute: dispute.id });
    await deliver(fake.disputeWebhook(dispute.id, "charge.dispute.resolve"));
    await deliver(fake.disputeWebhook(dispute.id, "charge.dispute.resolve")); // repeated

    // Not applied: it would refund more than the payment. Staff get an issue.
    const unmatched = await openIssue(row.id, "refund_unmatched");
    expect(unmatched.details).toMatchObject({
      reason: "exceeds_payment",
      payment: { amountMinor: FEE, refundedMinor: 200_000 },
    });
    const resolved = await openIssue(row.id, "dispute_resolved");
    expect(resolved.details).toMatchObject({
      refundAmountMinor: FEE,
      refundAppliedMinor: 0,
      paymentRefundedMinor: 200_000,
      awaitingRefund: true,
    });
    expect((await getApplicationBalance(admin, row.id)).totals.KES.refundedMinor).toBe(200_000);
    expect((await paymentOf(payment.id)).status).toBe("confirmed");

    // Staff record the loss by reversing the payment, then resolve.
    await expectCode(
      resolveReconciliationIssue(admin, {
        issueId: resolved.id,
        outcome: "payment_reversed",
        note: "Lost chargeback",
      }),
      "conflict",
    );
    await reversePayment(admin, { paymentId: payment.id, reason: "Lost chargeback" });
    await resolveReconciliationIssue(admin, {
      issueId: resolved.id,
      outcome: "payment_reversed",
      note: "Lost chargeback; payment reversed.",
    });
    const owed = (await getApplicationBalance(admin, row.id)).totals.KES;
    expect(owed).toEqual({
      outstandingMinor: FEE + TUITION,
      creditMinor: 0,
      refundedMinor: 200_000,
    });
    // The accepted application and the enrolment are untouched.
    expect((await reload(row.id)).status).toBe("accepted");
    const [enrolled] = await db.select().from(enrollments).where(eq(enrollments.id, enrolment.id));
    expect(enrolled.status).toBe("active");
  });

  it("4. resolves refund issues only with an outcome that matches the records, and audits it", async () => {
    const { row, reference } = await paidApplication();
    await deliver(fake.refundWebhook(fake.refund(reference, { status: "processed" }).id));
    const issue = await openIssue(row.id, "provider_reversed");
    const listed = (await listReconciliationIssues(admin, {})).find((i) => i.id === issue.id)!;
    expect(listed.outcomes).toEqual([
      "payment_reopened",
      "fee_not_outstanding",
      "refer_to_admissions",
    ]);
    const resolve = (outcome: string) =>
      resolveReconciliationIssue(admin, { issueId: issue.id, outcome, note: "Decided." });

    await expectCode(resolve("acknowledged"), "validation_failed");
    await expectCode(resolve("payment_reversed"), "validation_failed");
    // The fee is owed again, so "nothing outstanding" is refused.
    await expectCode(resolve("fee_not_outstanding"), "conflict");
    // Without permission, nothing.
    const reader = {
      db,
      actor: (await signInAdmin(db, ["academy.applications.read"])).actor,
    };
    await expectCode(
      resolveReconciliationIssue(reader, {
        issueId: issue.id,
        outcome: "payment_reopened",
        note: "x x",
      }),
      "forbidden",
    );

    // The refund an open issue is about cannot be changed either.
    await expect(
      db
        .update(reconciliationIssues)
        .set({ refundId: null })
        .where(eq(reconciliationIssues.id, issue.id)),
    ).rejects.toThrow();

    // Waive the fee first, then "nothing outstanding" is accepted.
    const [fee] = await fees(row.id);
    await waiveObligation(admin, { obligationId: fee.id, reason: "Hardship" });
    expect(await resolve("fee_not_outstanding")).toMatchObject({
      status: "resolved",
      outcome: "fee_not_outstanding",
      paymentHold: "none",
    });
    const [record] = await audit("reconciliation_issue.resolved");
    expect(record.data).toMatchObject({
      kind: "provider_reversed",
      outcome: "fee_not_outstanding",
      applicationId: row.id,
      refundId: issue.refundId,
      paymentHold: "none",
    });
    expect(record.actorAdminId).toBe(admin.actor!.adminUserId);
    const [stored] = await db
      .select()
      .from(reconciliationIssues)
      .where(eq(reconciliationIssues.id, issue.id));
    expect(stored).toMatchObject({ resolutionOutcome: "fee_not_outstanding", status: "resolved" });
    // Final: the database refuses any change to a resolved issue.
    await expect(
      db
        .update(reconciliationIssues)
        .set({ resolutionOutcome: "payment_reopened" })
        .where(eq(reconciliationIssues.id, issue.id)),
    ).rejects.toThrow();
  });

  it("5. lets the applicant pay again only when staff reopen payment, in a new window", async () => {
    const { row, reference } = await paidApplication();
    await deliver(fake.refundWebhook(fake.refund(reference, { status: "processed" }).id));
    const issue = await openIssue(row.id, "provider_reversed");
    const muchLater = new Date(row.submittedAt.getTime() + 30 * 24 * HOUR);

    // Under review: cannot pay, and never lapsed, however late.
    expect(await applicantPayment(db, await reload(row.id), fake.client())).toMatchObject({
      state: "review",
      canPay: false,
    });
    expect(await lapseUnpaidApplications(db, fake.client(), muchLater)).toBe(0);

    // Long after the original window, staff reopen payment.
    const before = Date.now();
    const result = await resolveReconciliationIssue(admin, {
      issueId: issue.id,
      outcome: "payment_reopened",
      note: "Refunded in error; applicant will pay again.",
    });
    expect(result.paymentHold).toBe("reopened");
    const [record] = await audit("reconciliation_issue.resolved");
    const dueAt = new Date((record.data as { paymentDueAt: string }).paymentDueAt).getTime();
    expect(dueAt).toBeGreaterThanOrEqual(before + 24 * HOUR - 1000);

    const view = await listApplicationRefunds(admin, row.id);
    expect(view.hold.state).toBe("reopened");
    const payment = await applicantPayment(db, await reload(row.id), fake.client());
    expect(payment).toMatchObject({ state: "unpaid", canPay: true });
    expect(new Date(payment.dueAt!).getTime()).toBe(dueAt);

    // Inside the new window: not lapsed. After it, unpaid: the usual lapse applies.
    expect(await lapseUnpaidApplications(db, fake.client(), new Date(dueAt - HOUR))).toBe(0);
    expect(await lapseUnpaidApplications(db, fake.client(), new Date(dueAt + HOUR))).toBe(1);
    expect((await reload(row.id)).status).toBe("lapsed");

    // And paying inside the window works (a second application).
    const other = await paidApplication();
    await deliver(fake.refundWebhook(fake.refund(other.reference, { status: "processed" }).id));
    await resolveReconciliationIssue(admin, {
      issueId: (await openIssue(other.row.id, "provider_reversed")).id,
      outcome: "payment_reopened",
      note: "Pay again.",
    });
    expect(await payRegistrationFee(db, other.row.id, fake, {}, new Date())).toBeTruthy();
    expect((await fees(other.row.id)).find((f) => f.kind === "registration")!.status).toBe(
      "settled",
    );
  });

  it("6. keeps a referred application from paying or lapsing until admissions decide, and changes no decision itself", async () => {
    const { row, reference } = await paidApplication();
    await deliver(fake.refundWebhook(fake.refund(reference, { status: "processed" }).id));
    await resolveReconciliationIssue(admin, {
      issueId: (await openIssue(row.id, "provider_reversed")).id,
      outcome: "refer_to_admissions",
      note: "Applicant asked for a refund; admissions to decide.",
    });
    const muchLater = new Date(row.submittedAt.getTime() + 60 * 24 * HOUR);
    expect(await lapseUnpaidApplications(db, fake.client(), muchLater)).toBe(0);
    expect((await reload(row.id)).status).toBe("submitted");
    expect(await applicantPayment(db, await reload(row.id), fake.client())).toMatchObject({
      state: "review",
      canPay: false,
    });
    await expectCode(startCheckout(db, fake.client(), await reload(row.id)), "conflict");
    expect((await getApplication(admin, row.id)).registrationFee?.state).toBe("review");
    expect((await listApplicationRefunds(admin, row.id)).hold).toEqual({
      state: "admissions",
      paymentDueAt: null,
    });

    // Reopening payment is refused for an application that can't take payment.
    const accepted = await paidApplication();
    await acceptApplication(admin, { applicationId: accepted.row.id });
    await deliver(fake.refundWebhook(fake.refund(accepted.reference, { status: "processed" }).id));
    const issue = await openIssue(accepted.row.id, "provider_reversed");
    expect((await reload(accepted.row.id)).status).toBe("accepted");
    // (accepted is payable, so reopening is allowed there; a withdrawn one is not)
    await db
      .update(applications)
      .set({ status: "withdrawn", statusChangedAt: new Date() })
      .where(eq(applications.id, accepted.row.id));
    await expectCode(
      resolveReconciliationIssue(admin, {
        issueId: issue.id,
        outcome: "payment_reopened",
        note: "Try",
      }),
      "conflict",
    );
  });

  it("7. shows staff each payment's amount, refunds, what still counts, allocation and open issues", async () => {
    const { row, reference, payment } = await paidApplication();
    const pending = fake.refund(reference, { amount: 100_000 });
    await deliver(fake.refundWebhook(pending.id));
    await deliver(
      fake.refundWebhook(fake.refund(reference, { amount: 300_000, status: "processed" }).id),
    );
    const view = await listApplicationRefunds(admin, row.id);
    expect(view.payments).toEqual([
      expect.objectContaining({
        id: payment.id,
        reference,
        status: "confirmed",
        amountMinor: FEE,
        refundedMinor: 300_000,
        pendingRefundMinor: 100_000,
        remainingMinor: FEE - 300_000,
        allocatedMinor: FEE - 300_000,
        unallocatedMinor: 0,
        openIssues: 1,
      }),
    ]);
    expect(view.hold.state).toBe("review");
    const balance = await getApplicationBalance(admin, row.id);
    expect(balance.obligations[0]).toMatchObject({
      amountMinor: FEE,
      paidMinor: FEE - 300_000,
      outstandingMinor: 300_000,
    });

    // Fully refunded: nothing still counts.
    fake.setRefundStatus(pending.id, "processed");
    await deliver(
      fake.refundWebhook(fake.refund(reference, { amount: FEE - 400_000, status: "processed" }).id),
    );
    await deliver(fake.refundWebhook(pending.id));
    const [after] = (await listApplicationRefunds(admin, row.id)).payments;
    expect(after).toMatchObject({
      status: "refunded",
      refundedMinor: FEE,
      pendingRefundMinor: 0,
      remainingMinor: 0,
      allocatedMinor: 0,
      unallocatedMinor: 0,
    });
  });

  it("9. reopens payment after a referral to admissions only through the governed action, in a new window", async () => {
    const { row, reference } = await paidApplication();
    const reopen = (
      applicationId: string,
      reason = "Admissions agreed the applicant may pay again.",
    ) => reopenApplicationPayment(admin, { applicationId, reason });

    // Nothing referred yet: refused.
    await expectCode(reopen(row.id), "conflict");
    await deliver(fake.refundWebhook(fake.refund(reference, { status: "processed" }).id));
    // Issue still open: resolve it instead.
    await expectCode(reopen(row.id), "conflict");
    await resolveReconciliationIssue(admin, {
      issueId: (await openIssue(row.id, "provider_reversed")).id,
      outcome: "refer_to_admissions",
      note: "Admissions to decide.",
    });

    // Permission, reason and existence are enforced.
    const reader = { db, actor: (await signInAdmin(db, ["academy.applications.read"])).actor };
    await expectCode(
      reopenApplicationPayment(reader, { applicationId: row.id, reason: "Please" }),
      "forbidden",
    );
    await expectCode(reopen(row.id, "  "), "validation_failed");
    await expectCode(reopen(randomUUID()), "not_found");

    // A payment attempt still in progress blocks it (no conflicting attempts).
    const [paid] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.applicationId, row.id));
    const [open] = await db
      .insert(paymentAttempts)
      .values({
        ...paid,
        id: randomUUID(),
        reference: `HZ-T-${randomUUID()}`,
        status: "pending",
        providerTransactionId: null,
        providerStatus: null,
        channel: null,
        resolvedAt: null,
      })
      .returning();
    await expectCode(reopen(row.id), "conflict");
    await db
      .update(paymentAttempts)
      .set({ status: "failed", resolvedAt: new Date() })
      .where(eq(paymentAttempts.id, open.id));

    const before = Date.now();
    const result = await reopen(row.id);
    expect(result.paymentHold).toBe("reopened");
    const dueAt = new Date(result.paymentDueAt).getTime();
    expect(dueAt).toBeGreaterThanOrEqual(before + 24 * HOUR - 1000);
    const [record] = await audit("application.payment_reopened");
    expect(record).toMatchObject({
      entityId: row.id,
      actorAdminId: admin.actor!.adminUserId,
      data: expect.objectContaining({
        reason: "Admissions agreed the applicant may pay again.",
        paymentDueAt: result.paymentDueAt,
        before: "admissions",
      }),
    });
    const [reopening] = await db
      .select()
      .from(paymentReopenings)
      .where(eq(paymentReopenings.applicationId, row.id));
    expect(reopening.reopenedByAdminId).toBe(admin.actor!.adminUserId);
    // The record cannot be changed or removed.
    await expect(
      db
        .update(paymentReopenings)
        .set({ reason: "Other" })
        .where(eq(paymentReopenings.id, reopening.id)),
    ).rejects.toThrow();
    await expect(
      db.delete(paymentReopenings).where(eq(paymentReopenings.id, reopening.id)),
    ).rejects.toThrow();

    // Application status untouched; applicant can pay; reopening twice refused.
    expect((await reload(row.id)).status).toBe("submitted");
    expect((await listApplicationRefunds(admin, row.id)).hold.state).toBe("reopened");
    const view = await applicantPayment(db, await reload(row.id), fake.client());
    expect(view).toMatchObject({ state: "unpaid", canPay: true });
    expect(new Date(view.dueAt!).getTime()).toBe(dueAt);
    await expectCode(reopen(row.id), "conflict");
    // Inside the new window it does not lapse; after it, the usual lapse applies.
    expect(await lapseUnpaidApplications(db, fake.client(), new Date(dueAt - HOUR))).toBe(0);
    expect(await payRegistrationFee(db, row.id, fake, {}, new Date())).toBeTruthy();
    expect((await fees(row.id)).find((f) => f.kind === "registration")!.status).toBe("settled");

    // Referred again after a later refund: payment closes again until reopened.
    const [second] = (
      await db.select().from(payments).where(eq(payments.applicationId, row.id))
    ).filter((p) => p.status === "confirmed");
    await deliver(
      fake.refundWebhook(fake.refund(second.providerReference!, { status: "processed" }).id),
    );
    await resolveReconciliationIssue(admin, {
      issueId: (await openIssue(row.id, "provider_reversed")).id,
      outcome: "refer_to_admissions",
      note: "Again.",
    });
    expect((await listApplicationRefunds(admin, row.id)).hold.state).toBe("admissions");

    // Not owed: refused. Not payable: refused.
    const waived = await paidApplication();
    await deliver(fake.refundWebhook(fake.refund(waived.reference, { status: "processed" }).id));
    await resolveReconciliationIssue(admin, {
      issueId: (await openIssue(waived.row.id, "provider_reversed")).id,
      outcome: "refer_to_admissions",
      note: "Decide.",
    });
    await waiveObligation(admin, {
      obligationId: (await fees(waived.row.id))[0].id,
      reason: "Hardship",
    });
    await expectCode(reopen(waived.row.id), "conflict");
    const withdrawn = await paidApplication();
    await deliver(fake.refundWebhook(fake.refund(withdrawn.reference, { status: "processed" }).id));
    await resolveReconciliationIssue(admin, {
      issueId: (await openIssue(withdrawn.row.id, "provider_reversed")).id,
      outcome: "refer_to_admissions",
      note: "Decide.",
    });
    await db
      .update(applications)
      .set({ status: "withdrawn", statusChangedAt: new Date() })
      .where(eq(applications.id, withdrawn.row.id));
    await expectCode(reopen(withdrawn.row.id), "conflict");
    expect(await audit("application.payment_reopened")).toHaveLength(1);
  });

  it("10. lets finance allocate unallocated money only within the same application, what is available and what is owed", async () => {
    const { row, a, b } = await paidTwice();
    await acceptApplication(admin, { applicationId: row.id });
    const tuition = (await fees(row.id)).find((f) => f.kind === "tuition")!;
    const registration = (await fees(row.id)).find((f) => f.kind === "registration")!;
    const allocate = (
      paymentId: string,
      obligationId: string,
      amount: string,
      requestKey: string = randomUUID(),
      reason = "Duplicate payment applied to tuition at the applicant's request.",
    ) => allocateUnallocatedPayment(admin, { paymentId, obligationId, amount, reason, requestKey });

    // Never automatic: the duplicate is still unallocated.
    expect(await liveAllocations(b.id)).toHaveLength(0);
    // Permission, amount and reason are enforced.
    const reader = { db, actor: (await signInAdmin(db, ["academy.applications.read"])).actor };
    await expectCode(
      allocateUnallocatedPayment(reader, {
        paymentId: b.id,
        obligationId: tuition.id,
        amount: "1",
        reason: "Try it",
        requestKey: randomUUID(),
      }),
      "forbidden",
    );
    await expectCode(allocate(b.id, tuition.id, "abc"), "validation_failed");
    await expectCode(allocate(b.id, tuition.id, "0"), "validation_failed");
    await expectCode(allocate(b.id, tuition.id, "1", randomUUID(), "x"), "validation_failed");
    // Another application's fee: never.
    const other = await paidApplication();
    await acceptApplication(admin, { applicationId: other.row.id });
    const otherTuition = (await fees(other.row.id)).find((f) => f.kind === "tuition")!;
    await expectCode(allocate(b.id, otherTuition.id, "1"), "not_found");
    // A fee already paid, and a payment with nothing unallocated.
    await expectCode(allocate(b.id, registration.id, "1"), "conflict");
    await expectCode(allocate(a.id, tuition.id, "1"), "conflict");

    const key = randomUUID();
    const first = await allocate(b.id, tuition.id, "2,000", key);
    expect(first).toMatchObject({ amountMinor: 200_000, allocatedMinor: 200_000, replayed: false });
    // A retry changes nothing and returns the same answer.
    expect(await allocate(b.id, tuition.id, "2,000", key)).toEqual({ ...first, replayed: true });
    expect(await liveAllocations(b.id)).toHaveLength(1);
    // The same key for something else is refused.
    await expectCode(allocate(b.id, tuition.id, "2,001", key), "conflict");
    // More than the fee still owes (299,950 left), and the error says how much.
    const tooMuch = await allocate(b.id, tuition.id, "3,000").catch((e: unknown) => e);
    expect(tooMuch).toMatchObject({
      code: "conflict",
      message: expect.stringContaining("2,999.50"),
    });

    // The rest: the earlier allocation is kept (reversed) and replaced by the combined one.
    const rest = await allocate(b.id, tuition.id, "2,999.50");
    expect(rest).toMatchObject({ amountMinor: 299_950, allocatedMinor: TUITION });
    const all = await db
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.paymentId, b.id));
    expect(all.map((x) => [x.amountMinor, x.reversedAt === null]).sort()).toEqual(
      [
        [200_000, false],
        [TUITION, true],
      ].sort(),
    );
    expect((await fees(row.id)).find((f) => f.kind === "tuition")!.status).toBe("settled");
    const records = await audit("payment.allocated");
    expect(records).toHaveLength(2);
    expect(
      records.find((r) => r.data && (r.data as { amountMinor: number }).amountMinor === 299_950)!
        .data,
    ).toMatchObject({
      replacedAllocationId: first.allocationId,
      obligationId: tuition.id,
      feeKind: "tuition",
      currency: "KES",
      availableBeforeMinor: FEE - 200_000,
      dueBeforeMinor: 299_950,
      feeSettled: true,
    });
    const [stored] = await db
      .select()
      .from(paymentAllocations)
      .where(eq(paymentAllocations.id, rest.allocationId));
    expect(stored).toMatchObject({
      allocatedByAdminId: admin.actor!.adminUserId,
      reason: expect.any(String),
    });
    // Staff allocation details cannot be changed afterwards.
    await expect(
      db
        .update(paymentAllocations)
        .set({ reason: "Changed" })
        .where(eq(paymentAllocations.id, stored.id)),
    ).rejects.toThrow();
    let balance = (await getApplicationBalance(admin, row.id)).totals.KES;
    expect(balance).toMatchObject({ outstandingMinor: 0, creditMinor: FEE - TUITION });

    // Money that is not available: a refund in progress, an open dispute, refunded money.
    const twice = await paidTwice();
    await acceptApplication(admin, { applicationId: twice.row.id });
    const tuition2 = (await fees(twice.row.id)).find((f) => f.kind === "tuition")!;
    const pendingRefund = fake.refund(twice.bRef, { amount: 1_000 });
    await deliver(fake.refundWebhook(pendingRefund.id));
    await expectCode(allocate(twice.b.id, tuition2.id, "1"), "conflict");
    fake.setRefundStatus(pendingRefund.id, "processed");
    await deliver(fake.refundWebhook(pendingRefund.id));
    const dispute = fake.dispute(twice.bRef);
    await deliver(fake.disputeWebhook(dispute.id));
    await expectCode(allocate(twice.b.id, tuition2.id, "1"), "conflict");
    await deliver(
      fake.refundWebhook(fake.refund(twice.bRef, { amount: FEE - 1_000, status: "processed" }).id),
    );
    expect((await paymentOf(twice.b.id)).status).toBe("refunded");
    await expectCode(allocate(twice.b.id, tuition2.id, "1"), "conflict");
    // Reversed money too.
    const third = await paidTwice();
    await acceptApplication(admin, { applicationId: third.row.id });
    await reversePayment(admin, { paymentId: third.b.id, reason: "Chargeback" });
    await expectCode(
      allocate(third.b.id, (await fees(third.row.id)).find((f) => f.kind === "tuition")!.id, "1"),
      "conflict",
    );
    balance = (await getApplicationBalance(admin, twice.row.id)).totals.KES;
    expect(balance.outstandingMinor).toBe(TUITION);
  });

  it("11. never leaves a lost dispute counted as paid: acknowledging waits for the refund, which is applied once", async () => {
    const { row, reference, payment } = await paidApplication();
    const dispute = fake.dispute(reference);
    await deliver(fake.disputeWebhook(dispute.id));
    // Accepted (or auto-accepted), with no refund record yet.
    const resolvedAt = new Date();
    Object.assign(fake.disputes.get(dispute.id)!, {
      status: "resolved",
      resolution: "merchant-accepted",
      refund_amount: null,
      resolvedAt: resolvedAt.toISOString(),
    });
    await deliver(fake.disputeWebhook(dispute.id, "charge.dispute.resolve"));
    const issue = await openIssue(row.id, "dispute_resolved");
    expect(issue.details).toMatchObject({ refundAppliedMinor: 0, awaitingRefund: true });
    const acknowledge = () =>
      resolveReconciliationIssue(admin, {
        issueId: issue.id,
        outcome: "acknowledged",
        note: "Seen.",
      });
    const refused = await acknowledge().catch((e: unknown) => e);
    expect(refused).toMatchObject({
      code: "conflict",
      details: expect.objectContaining({ reason: "dispute_refund_missing", shortfallMinor: FEE }),
    });
    // The money cannot be allocated elsewhere meanwhile either.
    expect((await paymentOf(payment.id)).status).toBe("confirmed");

    // The refund appears later: the job's recheck finds and applies it.
    fake.refund(reference, { status: "processed", dispute: dispute.id });
    const later = new Date(Date.now() + 11 * 60_000);
    await reconcileDisputes(db, fake.client(), later);
    expect((await paymentOf(payment.id)).status).toBe("refunded");
    // The webhook for the same refund afterwards changes nothing more.
    const [refund] = await db
      .select()
      .from(paymentRefunds)
      .where(eq(paymentRefunds.paymentId, payment.id));
    await deliver(fake.refundWebhook(Number(refund.providerRefundId)));
    expect((await getApplicationBalance(admin, row.id)).totals.KES).toMatchObject({
      refundedMinor: FEE,
      outstandingMinor: FEE,
    });
    await expect(acknowledge()).resolves.toMatchObject({ outcome: "acknowledged" });

    // Declined: acknowledging is fine at once.
    const won = await paidApplication();
    const wonDispute = fake.dispute(won.reference);
    await deliver(fake.disputeWebhook(wonDispute.id));
    Object.assign(fake.disputes.get(wonDispute.id)!, {
      status: "resolved",
      resolution: "declined",
      resolvedAt: new Date().toISOString(),
    });
    await deliver(fake.disputeWebhook(wonDispute.id, "charge.dispute.resolve"));
    await expect(
      resolveReconciliationIssue(admin, {
        issueId: (await openIssue(won.row.id, "dispute_resolved")).id,
        outcome: "acknowledged",
        note: "Won.",
      }),
    ).resolves.toMatchObject({ outcome: "acknowledged" });
    expect((await getApplicationBalance(admin, won.row.id)).totals.KES.outstandingMinor).toBe(0);

    // Staff reversal first, then the dispute's refund: still counted once.
    const lost = await paidApplication();
    const lostDispute = fake.dispute(lost.reference);
    await deliver(fake.disputeWebhook(lostDispute.id));
    Object.assign(fake.disputes.get(lostDispute.id)!, {
      status: "resolved",
      resolution: "merchant-accepted",
      refund_amount: FEE,
      resolvedAt: new Date().toISOString(),
    });
    await deliver(fake.disputeWebhook(lostDispute.id, "charge.dispute.resolve"));
    await reversePayment(admin, { paymentId: lost.payment.id, reason: "Lost chargeback" });
    await deliver(
      fake.refundWebhook(
        fake.refund(lost.reference, { status: "processed", dispute: lostDispute.id }).id,
      ),
    );
    expect((await paymentOf(lost.payment.id)).status).toBe("reversed");
    expect((await getApplicationBalance(admin, lost.row.id)).totals.KES.outstandingMinor).toBe(FEE);
    expect(await liveAllocations(lost.payment.id)).toHaveLength(0);
    await expect(
      resolveReconciliationIssue(admin, {
        issueId: (await openIssue(lost.row.id, "dispute_resolved")).id,
        outcome: "acknowledged",
        note: "Reversed already.",
      }),
    ).resolves.toMatchObject({ outcome: "acknowledged" });
    expect(await db.select().from(paymentDisputes)).toHaveLength(3);
  });

  it("12. after a partial refund and reopening, charges only the refunded part and settles the fee exactly", async () => {
    const { row, reference, payment } = await paidApplication();
    await deliver(
      fake.refundWebhook(fake.refund(reference, { amount: 400_000, status: "processed" }).id),
    );
    await resolveReconciliationIssue(admin, {
      issueId: (await openIssue(row.id, "provider_reversed")).id,
      outcome: "payment_reopened",
      note: "Applicant pays the refunded part.",
    });

    // The applicant sees, and is charged, only what is still owed.
    const view = await applicantView(db, await reload(row.id));
    expect(view.registrationFee).toMatchObject({
      amountMinor: FEE,
      dueMinor: 400_000,
      state: "unpaid",
    });
    const second = (await payRegistrationFee(db, row.id, fake, {}, new Date()))!;
    const [attempt] = await db
      .select()
      .from(paymentAttempts)
      .where(eq(paymentAttempts.reference, second));
    expect(attempt).toMatchObject({ amountMinor: 400_000, status: "succeeded" });

    // Settled at exactly the fee: 5,999 + 4,000, nothing left unallocated, no new issue.
    const [registration] = (await fees(row.id)).filter((f) => f.kind === "registration");
    expect(registration.status).toBe("settled");
    const all = await db.select().from(payments).where(eq(payments.applicationId, row.id));
    expect(all).toHaveLength(2);
    const topUp = all.find((p) => p.id !== payment.id)!;
    expect(topUp.amountMinor).toBe(400_000);
    const sum = async (id: string) =>
      (await liveAllocations(id)).reduce((s, a) => s + a.amountMinor, 0);
    expect(await sum(payment.id)).toBe(FEE - 400_000);
    expect(await sum(topUp.id)).toBe(400_000);
    expect((await issuesOf(row.id)).filter((i) => i.status === "open")).toHaveLength(0);
    expect((await applicantView(db, await reload(row.id))).registrationFee).toMatchObject({
      dueMinor: 0,
      state: "paid",
    });
  });

  it("refuses the emergency 0008 rollback once staff allocations exist", async () => {
    const { readFileSync } = await import("node:fs");
    const { row, b } = await paidTwice();
    await acceptApplication(admin, { applicationId: row.id });
    await allocateUnallocatedPayment(admin, {
      paymentId: b.id,
      obligationId: (await fees(row.id)).find((f) => f.kind === "tuition")!.id,
      amount: "100",
      reason: "Applied to tuition",
      requestKey: randomUUID(),
    });
    const rollback = readFileSync("docs/database/rollback-0008.sql", "utf8").replace(
      /^\\set .*$/m,
      "",
    );
    await expect(db.execute(sql.raw(rollback))).rejects.toThrow(/already holds/);
  });

  it("refuses the emergency 0008 rollback once refund data exists", async () => {
    const { readFileSync } = await import("node:fs");
    const { reference } = await paidApplication();
    await deliver(fake.refundWebhook(fake.refund(reference, { amount: 1_000 }).id));
    const rollback = readFileSync("docs/database/rollback-0008.sql", "utf8").replace(
      /^\\set .*$/m,
      "",
    );
    await expect(db.execute(sql.raw(rollback))).rejects.toThrow(
      /already holds refund or dispute data/,
    );
    // Nothing was removed.
    expect(await db.select().from(paymentRefunds)).toHaveLength(1);
  });

  it("8. stores and logs webhook processing errors without query parameters, addresses or request details", async () => {
    const { reference } = await paidApplication();
    const leaky = new Error(
      'Failed query: insert into "audit_events" ("data") values ($1)\nparams: {"email":"payer@example.test","phone":"+254712000999"}',
    );
    const failing: PaystackVerifier = {
      ...fake.client(),
      listRefunds: async () => {
        throw leaky;
      },
    };
    const refund = fake.refund(reference, { status: "processed" });
    const webhook = fake.refundWebhook(refund.id);
    const raw = Buffer.from(webhook.body);
    const event = (await storeEvent(db, JSON.parse(webhook.body), raw))!;
    await expect(processEvent(db, failing, event)).rejects.toThrow();
    const [stored] = await db
      .select()
      .from(paymentProviderEvents)
      .where(eq(paymentProviderEvents.id, event.id));
    expect(stored.lastError).toBe("Error");
    expect(stored.processedAt).toBeNull();

    // Other errors keep a message, with URLs, emails and numbers removed.
    expect(
      safeErrorText(
        new Error("GET https://api.paystack.co/refund?x=1 failed for a@b.example +254712000999"),
      ),
    ).toBe("Error GET <url> failed for <email> <number>");
    // A database error: SQLSTATE and constraint only, never the detail.
    const dbError = Object.assign(new Error('duplicate key value violates unique constraint "x"'), {
      code: "23505",
      constraint: "payments_provider_reference_key",
      detail: "Key (provider_reference)=(secret-ref) already exists.",
    });
    expect(safeErrorText(dbError)).toBe(
      "Error code=23505 constraint=payments_provider_reference_key",
    );
    // Request logs: frames only, never the first stack line (it repeats the message).
    const logged = loggableError(leaky);
    expect(JSON.stringify(logged)).not.toMatch(/payer@example|254712000999|params/);
    expect(logged.frames?.length).toBeGreaterThan(0);
  });
});
