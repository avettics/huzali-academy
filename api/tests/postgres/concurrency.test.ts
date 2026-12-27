import { randomUUID } from "node:crypto";

import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { publishIntake, transitionIntake, updateOffering } from "@/modules/academy/intakes";
import type { AdminContext } from "@/auth/admin-context";
import { suspendAdmin } from "@/modules/administrators/admins";
import { inviteAdmin } from "@/modules/administrators/invitations";
import { resolveActor } from "@/auth/actor";
import { submitApplication } from "@/modules/admissions/public";
import { acceptApplication } from "@/modules/admissions/review";
import { assignClass, enrollApplicant } from "@/modules/enrollment/enrollments";
import { applicationBalance } from "@/modules/finance/obligations";
import { allocateUnallocatedPayment, reversePayment } from "@/modules/finance/payments";
import { resolveReconciliationIssue } from "@/modules/payments/admin";
import { lapseUnpaidApplications, startCheckout, verifyAttempt } from "@/modules/payments/online";
import { recordRefund, syncPaymentRefunds } from "@/modules/payments/refunds";
import { consumeRateLimit } from "@/shared/rate-limit";
import * as schema from "@/database/schema";
import type { Database } from "@/database/types";
import { isAppError } from "@/shared/errors";
import { updateSetting } from "@/modules/settings/settings";
import { createTrainingClass } from "@/modules/academy/classes";

import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { FakeIdentity } from "../support/identity";
import { FakePaystack, payRegistrationFee } from "../support/paystack";
import { createTemporaryDatabase, testDatabaseUrl } from "../support/postgres";

/*
 * Concurrency tests against a real PostgreSQL server (PGlite runs one
 * connection, so it cannot race). Skipped unless TEST_DATABASE_URL is set.
 * They never touch that database's data: each run creates its own temporary
 * database next to it, and drops it at the end. The role needs CREATEDB
 * (Neon's default owner role has it). Point it at a development branch.
 */
const during = new Date("2026-12-20T09:00:00Z");
const NOTICE = "concurrency-test";

function codeOf(result: PromiseSettledResult<unknown>) {
  if (result.status === "fulfilled") return "ok";
  if (isAppError(result.reason)) return result.reason.code;
  // Anything else: the message's first line and the database error code
  // underneath (a "Failed query" error hides it in its cause).
  let code: string | undefined;
  for (
    let e: unknown = result.reason, i = 0;
    e && i < 5;
    e = (e as { cause?: unknown }).cause, i++
  ) {
    code ??= (e as { code?: string }).code;
  }
  return `${String(result.reason).split("\n")[0].slice(0, 80)} [${code ?? "no code"}]`;
}

describe.skipIf(!testDatabaseUrl)("real PostgreSQL concurrency", () => {
  let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
  let db: Database;
  let ctx: AdminContext;
  let setup: Awaited<ReturnType<typeof configureEastleigh>>;
  let phones = 0;

  const form = () => ({
    submissionKey: randomUUID(),
    intakeSlug: "eastleigh-intake",
    programmeSlug: "beauty-training-programme",
    fullName: "Test Applicant",
    phone: `+2547${String(10_000_000 + ++phones).slice(-8)}`,
    email: `applicant${phones}@example.test`,
    privacyNoticeVersion: NOTICE,
    privacyAcknowledged: true,
  });
  const publicCtx = () => ({ db, clientId: randomUUID(), now: during });

  async function submittedApplication() {
    const { reference } = await submitApplication(publicCtx(), form());
    const [row] = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.reference, reference));
    return row.id;
  }

  /* Acceptance needs the registration fee confirmed first (mocked Paystack). */
  async function acceptedApplication() {
    const applicationId = await submittedApplication();
    await payRegistrationFee(db, applicationId);
    await acceptApplication(ctx, { applicationId });
    return applicationId;
  }

  beforeAll(async () => {
    temporary = await createTemporaryDatabase(8);
    db = temporary.db;

    ctx = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    setup = await configureEastleigh(ctx);
    await publishIntake(ctx, setup.intake.id);
    await updateSetting(ctx, "applications.privacyNoticeVersion", NOTICE);
    await updateSetting(
      ctx,
      "applications.privacyNoticeUrl",
      "https://academy.example.test/privacy",
    );
    await updateSetting(ctx, "enrollments.requiredPaidFees", []);
    await updateSetting(ctx, "rateLimits.applicationSubmissions", {
      limit: 10_000,
      windowMinutes: 60,
    });
  }, 120_000);

  afterAll(async () => {
    await temporary?.drop();
  });

  it("enrols exactly as many students as there are places", async () => {
    await updateOffering(ctx, setup.offering.id, { capacity: 3 });
    const ids = [];
    for (let i = 0; i < 10; i++) ids.push(await acceptedApplication());
    const results = await Promise.allSettled(
      ids.map((applicationId) => enrollApplicant(ctx, { applicationId })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(
      results
        .map(codeOf)
        .filter((c) => c !== "ok")
        .every((c) => c === "conflict"),
    ).toBe(true);
    const [{ n }] = await db.select({ n: count() }).from(schema.enrollments);
    expect(n).toBe(3);
  });

  it("fills a class to exactly its capacity under concurrent assignment", async () => {
    await updateOffering(ctx, setup.offering.id, { capacity: null });
    const small = await createTrainingClass(ctx, setup.offering.id, {
      name: "Race",
      capacity: 2,
    });
    const enrollmentIds = [];
    for (let i = 0; i < 6; i++) {
      enrollmentIds.push(
        (
          await enrollApplicant(ctx, {
            applicationId: await acceptedApplication(),
          })
        ).id,
      );
    }
    const results = await Promise.allSettled(
      enrollmentIds.map((enrollmentId) =>
        assignClass(ctx, { enrollmentId, trainingClassId: small.id }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const [{ n }] = await db
      .select({ n: count() })
      .from(schema.enrollments)
      .where(eq(schema.enrollments.trainingClassId, small.id));
    expect(n).toBe(2);
  });

  it("accepts no application once staff close the intake, however they race", async () => {
    const before = (await db.select({ n: count() }).from(schema.applications))[0].n;
    const attempts = Array.from({ length: 12 }, () => submitApplication(publicCtx(), form()));
    const [closed, ...results] = await Promise.allSettled([
      transitionIntake(ctx, setup.intake.id, "closed"),
      ...attempts,
    ]);
    expect(closed.status).toBe("fulfilled");
    const accepted = results.filter((r) => r.status === "fulfilled").length;
    expect(results.map(codeOf).every((c) => c === "ok" || c === "conflict")).toBe(true);
    const total = async () => (await db.select({ n: count() }).from(schema.applications))[0].n;
    expect(await total()).toBe(before + accepted);
    // Closed is committed: every later submission is refused.
    const late = await Promise.allSettled(
      Array.from({ length: 5 }, () => submitApplication(publicCtx(), form())),
    );
    expect(late.map(codeOf)).toEqual(Array(5).fill("conflict"));
    expect(await total()).toBe(before + accepted);
    await transitionIntake(ctx, setup.intake.id, "published");
  });

  it("records a verified payment once, however many verifications race (mocked Paystack)", async () => {
    const applicationId = await submittedApplication();
    const fake = new FakePaystack();
    const paystack = fake.client();
    const [application] = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.id, applicationId));
    const now = new Date(application.submittedAt.getTime() + 60_000);
    await startCheckout(db, paystack, application, now);
    const [attempt] = await db
      .select()
      .from(schema.paymentAttempts)
      .where(eq(schema.paymentAttempts.applicationId, applicationId));
    fake.settle(attempt.reference);
    // Webhook, return page, reconciliation and staff re-check all at once.
    const results = await Promise.all(
      Array.from({ length: 8 }, () => verifyAttempt(db, paystack, attempt, now)),
    );
    expect(new Set(results)).toEqual(new Set(["succeeded"]));
    const recorded = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.applicationId, applicationId));
    expect(recorded).toHaveLength(1);
    const [obligation] = await db
      .select()
      .from(schema.feeObligations)
      .where(eq(schema.feeObligations.applicationId, applicationId));
    const allocated = (await db.select().from(schema.paymentAllocations))
      .filter((a) => a.obligationId === obligation.id)
      .reduce((sum, a) => sum + a.amountMinor, 0);
    expect(allocated).toBe(obligation.amountMinor);
    expect(obligation.status).toBe("settled");
  });

  /* A submitted application whose registration fee was paid online (mocked Paystack). */
  async function paidApplication(fake: FakePaystack) {
    const applicationId = await submittedApplication();
    const reference = (await payRegistrationFee(db, applicationId, fake))!;
    const [payment] = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.applicationId, applicationId));
    return { applicationId, reference, payment };
  }

  it("applies a processed refund once, however many lookups race (mocked Paystack)", async () => {
    const fake = new FakePaystack();
    const { applicationId, reference, payment } = await paidApplication(fake);
    fake.refund(reference, { status: "processed" });
    // Webhook deliveries, the scheduled sweep and a staff check all at once.
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => syncPaymentRefunds(db, fake.client(), payment)),
    );
    expect(results.map(codeOf)).toEqual(Array(8).fill("ok"));
    const refunds = await db
      .select()
      .from(schema.paymentRefunds)
      .where(eq(schema.paymentRefunds.paymentId, payment.id));
    expect(refunds).toHaveLength(1);
    expect(refunds[0].appliedAt).not.toBeNull();
    const [after] = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.id, payment.id));
    expect(after.status).toBe("refunded");
    const issues = await db
      .select()
      .from(schema.reconciliationIssues)
      .where(eq(schema.reconciliationIssues.applicationId, applicationId));
    expect(issues.map((i) => i.kind)).toEqual(["provider_reversed"]);
    const [{ refunded }] = await db
      .select({ refunded: count() })
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.action, "payment.refunded"));
    expect(refunded).toBeGreaterThanOrEqual(1);
    const live = (await db.select().from(schema.paymentAllocations)).filter(
      (a) => a.paymentId === payment.id && a.reversedAt === null,
    );
    expect(live).toHaveLength(0);
  });

  it("never applies more refunds than a payment, however they race (mocked Paystack)", async () => {
    const fake = new FakePaystack();
    const { payment, reference } = await paidApplication(fake);
    const third = Math.floor(payment.amountMinor / 3);
    // Four processed refunds of a third each: at most three can fit.
    const reported = Array.from({ length: 4 }, () =>
      fake.refund(reference, { amount: third, status: "processed" }),
    );
    const results = await Promise.allSettled(
      reported.map((r) =>
        recordRefund(db, payment.id, {
          id: String(r.id),
          transactionId: String(r.transaction),
          transactionReference: reference,
          amountMinor: r.amount,
          currency: r.currency,
          status: r.status,
          domain: r.domain,
          disputeId: null,
          refundedAt: new Date(),
        }),
      ),
    );
    expect(results.map(codeOf)).toEqual(Array(4).fill("ok"));
    const refunds = await db
      .select()
      .from(schema.paymentRefunds)
      .where(eq(schema.paymentRefunds.paymentId, payment.id));
    const applied = refunds.filter((r) => r.appliedAt !== null);
    expect(applied).toHaveLength(3);
    expect(applied.reduce((sum, r) => sum + r.amountMinor, 0)).toBeLessThanOrEqual(
      payment.amountMinor,
    );
    const live = (await db.select().from(schema.paymentAllocations)).filter(
      (a) => a.paymentId === payment.id && a.reversedAt === null,
    );
    expect(live.reduce((sum, a) => sum + a.amountMinor, 0)).toBe(payment.amountMinor - 3 * third);
    const unmatched = await db
      .select()
      .from(schema.reconciliationIssues)
      .where(eq(schema.reconciliationIssues.kind, "refund_unmatched"));
    expect(unmatched.filter((i) => i.paymentId === payment.id)).toHaveLength(1);
  });

  it("a refund landing during acceptance leaves a consistent result (mocked Paystack)", async () => {
    for (let round = 0; round < 3; round++) {
      const fake = new FakePaystack();
      const { applicationId, reference, payment } = await paidApplication(fake);
      fake.refund(reference, { status: "processed" });
      const [accept, refund] = await Promise.allSettled([
        acceptApplication(ctx, { applicationId }),
        syncPaymentRefunds(db, fake.client(), payment),
      ]);
      expect(codeOf(refund)).toBe("ok");
      // Acceptance either finished first, or waited on the fee and was refused.
      expect(["ok", "conflict"]).toContain(codeOf(accept));
      const [application] = await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.id, applicationId));
      const [issue] = await db
        .select()
        .from(schema.reconciliationIssues)
        .where(eq(schema.reconciliationIssues.applicationId, applicationId));
      expect(application.status).toBe(codeOf(accept) === "ok" ? "accepted" : "submitted");
      expect(issue.kind).toBe("provider_reversed");
      const fees = await db
        .select()
        .from(schema.feeObligations)
        .where(eq(schema.feeObligations.applicationId, applicationId));
      expect(fees.find((f) => f.kind === "registration")!.status).toBe("outstanding");
    }
  });

  it("staff reopening payment while lapsing runs never lapses the application (mocked Paystack)", async () => {
    for (let round = 0; round < 4; round++) {
      const fake = new FakePaystack();
      const { applicationId, reference, payment } = await paidApplication(fake);
      fake.refund(reference, { status: "processed" });
      await syncPaymentRefunds(db, fake.client(), payment);
      // The original payment window ended long ago.
      await db
        .update(schema.applications)
        .set({ submittedAt: new Date(Date.now() - 72 * 3_600_000) })
        .where(eq(schema.applications.id, applicationId));
      const [issue] = await db
        .select()
        .from(schema.reconciliationIssues)
        .where(eq(schema.reconciliationIssues.applicationId, applicationId));
      const soon = new Date(Date.now() + 3_600_000);
      const [resolved, lapsed] = await Promise.allSettled([
        resolveReconciliationIssue(ctx, {
          issueId: issue.id,
          outcome: "payment_reopened",
          note: "Applicant will pay again.",
        }),
        lapseUnpaidApplications(db, fake.client(), soon),
      ]);
      expect(codeOf(resolved)).toBe("ok");
      expect(codeOf(lapsed)).toBe("ok");
      // Either lapsing saw the issue open, or it saw the new window: never lapsed.
      const [application] = await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.id, applicationId));
      expect(application.status).toBe("submitted");
    }
  });

  it("two staff resolving one issue at once: exactly one outcome is recorded (mocked Paystack)", async () => {
    const fake = new FakePaystack();
    const { applicationId, reference, payment } = await paidApplication(fake);
    fake.refund(reference, { status: "processed" });
    await syncPaymentRefunds(db, fake.client(), payment);
    const [issue] = await db
      .select()
      .from(schema.reconciliationIssues)
      .where(eq(schema.reconciliationIssues.applicationId, applicationId));
    const results = await Promise.allSettled(
      (["payment_reopened", "refer_to_admissions", "payment_reopened"] as const).map((outcome) =>
        resolveReconciliationIssue(ctx, { issueId: issue.id, outcome, note: "Decided." }),
      ),
    );
    expect(results.map(codeOf).sort()).toEqual(["invalid_transition", "invalid_transition", "ok"]);
    const resolutions = await db
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.entityId, issue.id));
    expect(resolutions.filter((r) => r.action === "reconciliation_issue.resolved")).toHaveLength(1);
  });

  it("a staff reversal racing a partial refund never takes the refunded part twice (mocked Paystack)", async () => {
    for (let round = 0; round < 3; round++) {
      const fake = new FakePaystack();
      const { applicationId, reference, payment } = await paidApplication(fake);
      const quarter = Math.floor(payment.amountMinor / 4);
      fake.refund(reference, { amount: quarter, status: "processed" });
      const [reversed, refunded] = await Promise.allSettled([
        reversePayment(ctx, { paymentId: payment.id, reason: "Chargeback" }),
        syncPaymentRefunds(db, fake.client(), payment),
      ]);
      expect(codeOf(reversed)).toBe("ok");
      expect(codeOf(refunded)).toBe("ok");
      const balance = await applicationBalance(db, applicationId);
      expect(balance.totals.KES).toEqual({
        outstandingMinor: payment.amountMinor,
        creditMinor: 0,
        refundedMinor: quarter,
      });
      const live = (await db.select().from(schema.paymentAllocations)).filter(
        (a) => a.paymentId === payment.id && a.reversedAt === null,
      );
      expect(live).toHaveLength(0);
    }
  });

  /*
   * Two successful checkouts for one registration fee, then the first is
   * refunded in full: the fee is owed again and the second payment's money
   * is unallocated (mocked Paystack).
   */
  async function unallocatedMoney(fake: FakePaystack) {
    const applicationId = await submittedApplication();
    const [row] = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.id, applicationId));
    const client = fake.client();
    const at = (m: number) => new Date(row.submittedAt.getTime() + m * 60_000);
    const pending = async () =>
      (
        await db
          .select()
          .from(schema.paymentAttempts)
          .where(eq(schema.paymentAttempts.applicationId, applicationId))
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
    const [stale] = await db
      .select()
      .from(schema.paymentAttempts)
      .where(eq(schema.paymentAttempts.id, first.id));
    await verifyAttempt(db, client, stale, at(5));
    const all = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.applicationId, applicationId));
    const used = all.find((p) => p.providerReference === second.reference)!;
    const spare = all.find((p) => p.providerReference === first.reference)!;
    fake.refund(second.reference, { status: "processed" });
    await syncPaymentRefunds(db, client, used);
    const [fee] = await db
      .select()
      .from(schema.feeObligations)
      .where(eq(schema.feeObligations.applicationId, applicationId));
    expect(fee.status).toBe("outstanding");
    return { applicationId, spare, spareRef: first.reference, fee };
  }

  const liveAllocated = async (paymentId: string) =>
    (await db.select().from(schema.paymentAllocations))
      .filter((a) => a.paymentId === paymentId && a.reversedAt === null)
      .reduce((t, a) => t + a.amountMinor, 0);

  it("concurrent staff allocations never exceed what the fee owes or the payment holds (mocked Paystack)", async () => {
    const fake = new FakePaystack();
    const { spare, fee } = await unallocatedMoney(fake);
    const quarter = fee.amountMinor / 4;
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        allocateUnallocatedPayment(ctx, {
          paymentId: spare.id,
          obligationId: fee.id,
          amount: (quarter / 100).toFixed(2),
          reason: "Spare payment applied to the fee.",
          requestKey: randomUUID(),
        }),
      ),
    );
    expect(results.map(codeOf).sort()).toEqual(["conflict", "conflict", "ok", "ok", "ok", "ok"]);
    expect(await liveAllocated(spare.id)).toBe(fee.amountMinor);
    const [after] = await db
      .select()
      .from(schema.feeObligations)
      .where(eq(schema.feeObligations.id, fee.id));
    expect(after.status).toBe("settled");
  });

  it("the same allocation request sent many times at once is applied once (mocked Paystack)", async () => {
    const fake = new FakePaystack();
    const { spare, fee } = await unallocatedMoney(fake);
    const requestKey = randomUUID();
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        allocateUnallocatedPayment(ctx, {
          paymentId: spare.id,
          obligationId: fee.id,
          amount: "1000",
          reason: "Spare payment applied to the fee.",
          requestKey,
        }),
      ),
    );
    expect(results.map(codeOf)).toEqual(Array(5).fill("ok"));
    const replayed = results.map(
      (r) => (r as PromiseFulfilledResult<{ replayed: boolean }>).value.replayed,
    );
    expect(replayed.filter((x) => !x)).toHaveLength(1);
    expect(await liveAllocated(spare.id)).toBe(100_000);
  });

  it("an allocation racing a refund of the same money never counts it twice (mocked Paystack)", async () => {
    for (let round = 0; round < 3; round++) {
      const fake = new FakePaystack();
      const { spare, spareRef, fee } = await unallocatedMoney(fake);
      const half = spare.amountMinor / 2;
      fake.refund(spareRef, { amount: half, status: "processed" });
      const [allocated, refunded] = await Promise.allSettled([
        allocateUnallocatedPayment(ctx, {
          paymentId: spare.id,
          obligationId: fee.id,
          amount: (fee.amountMinor / 100).toFixed(2),
          reason: "Spare payment applied to the fee.",
          requestKey: randomUUID(),
        }),
        syncPaymentRefunds(db, fake.client(), spare),
      ]);
      expect(codeOf(refunded)).toBe("ok");
      // Allocated first (then the refund trims it), or refused once the refund applied.
      expect(["ok", "conflict"]).toContain(codeOf(allocated));
      const [{ refunded: applied }] = (
        await db
          .select()
          .from(schema.paymentRefunds)
          .where(eq(schema.paymentRefunds.paymentId, spare.id))
      ).map((r) => ({ refunded: r.appliedAt ? r.amountMinor : 0 }));
      expect(applied).toBe(half);
      expect(await liveAllocated(spare.id)).toBe(codeOf(allocated) === "ok" ? half : 0);
    }
  });

  it("opens one checkout when an applicant starts paying in several tabs at once", async () => {
    const applicationId = await submittedApplication();
    const fake = new FakePaystack();
    const paystack = fake.client();
    const [application] = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.id, applicationId));
    const now = new Date(application.submittedAt.getTime() + 60_000);
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => startCheckout(db, paystack, application, now)),
    );
    const urls = new Set(
      results.flatMap((r) =>
        r.status === "fulfilled" && r.value.status === "redirect" ? [r.value.checkoutUrl] : [],
      ),
    );
    expect(urls.size).toBe(1);
    for (const r of results) if (r.status === "rejected") expect(codeOf(r)).toBe("conflict");
    const attempts = await db
      .select()
      .from(schema.paymentAttempts)
      .where(eq(schema.paymentAttempts.applicationId, applicationId));
    expect(attempts).toHaveLength(1);
    expect(fake.transactions.size).toBe(1);
  });

  it("turns simultaneous copies of one submission into one application", async () => {
    const values = form();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => submitApplication(publicCtx(), values)),
    );
    const references = new Set(
      results
        .filter((r) => r.status === "fulfilled")
        .map((r) => (r as PromiseFulfilledResult<{ reference: string }>).value.reference),
    );
    expect(results.map(codeOf)).toEqual(Array(6).fill("ok"));
    expect(references.size).toBe(1);

    // Different forms with the same email: exactly one application.
    const sameEmail = { ...form() };
    const racing = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        submitApplication(publicCtx(), {
          ...sameEmail,
          submissionKey: randomUUID(),
        }),
      ),
    );
    expect(racing.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(racing.filter((r) => r.status === "rejected").map(codeOf)).toEqual(
      Array(5).fill("conflict"),
    );
  });

  it("admits exactly the configured number of attempts", async () => {
    await updateSetting(ctx, "rateLimits.paymentSubmissions", {
      limit: 5,
      windowMinutes: 60,
    });
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        consumeRateLimit(db, "paymentSubmissions", "203.0.113.9", during),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
  });

  it("links an invited administrator once, however many first requests arrive at once", async () => {
    const identity = new FakeIdentity();
    const inviter = await signInAdmin(db, ["platform.users.manage"]);
    const invitation = await inviteAdmin(
      { db, actor: inviter.actor },
      {
        email: "parallel@example.test",
        displayName: "Parallel",
        permissions: ["academy.applications.read"],
      },
      { identity },
    );
    identity.addUser({
      id: "user_parallel",
      verifiedEmails: ["parallel@example.test"],
      adminInvitationId: invitation.id,
    });
    // A first page load sends several authenticated requests together.
    const actors = await Promise.all(
      Array.from({ length: 6 }, () => resolveActor(db, identity, "user_parallel")),
    );
    expect(actors.every((a) => a !== null)).toBe(true);
    expect(new Set(actors.map((a) => a!.adminUserId)).size).toBe(1);
    const linked = await db
      .select()
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.clerkUserId, "user_parallel"));
    expect(linked).toHaveLength(1);
  });

  it("two administrators suspending each other cannot leave nobody in charge", async () => {
    const a = await signInAdmin(db, ["platform.users.manage"]);
    const b = await signInAdmin(db, ["platform.users.manage"]);
    // Leave only these two able to manage administrators.
    await db
      .update(schema.adminUsers)
      .set({ status: "suspended" })
      .where(eq(schema.adminUsers.id, ctx.actor!.adminUserId));
    const results = await Promise.allSettled([
      suspendAdmin({ db, actor: a.actor }, { adminUserId: b.adminUserId }),
      suspendAdmin({ db, actor: b.actor }, { adminUserId: a.adminUserId }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const active = await db
      .select()
      .from(schema.adminUsers)
      .where(eq(schema.adminUsers.status, "active"));
    expect(
      active.map((x) => x.id).filter((id) => id === a.adminUserId || id === b.adminUserId),
    ).toHaveLength(1);
  });
});
