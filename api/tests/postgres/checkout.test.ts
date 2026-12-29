import { randomUUID } from "node:crypto";

import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import * as schema from "@/database/schema";
import type { Database } from "@/database/types";
import { publishIntake } from "@/modules/academy/intakes";
import { submitApplication } from "@/modules/admissions/public";
import { withdrawApplication } from "@/modules/admissions/review";
import { startCheckout, verifyAttempt } from "@/modules/payments/online";
import type { PaystackClient } from "@/modules/payments/paystack";
import { processEvent, storeEvent } from "@/modules/payments/webhooks";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { FakePaystack } from "../support/paystack";
import { createTemporaryDatabase } from "../support/postgres";

/*
 * Checkout against payments, webhooks and staff decisions happening at the
 * same time, on real PostgreSQL connections. Nothing here depends on
 * timing: the competing event runs either inside the simulated Paystack
 * call, or in a transaction that commits only once PostgreSQL reports the
 * checkout waiting for its lock.
 */
const applied = new Date("2026-12-20T09:00:00Z");
const minutes = (n: number) => new Date(applied.getTime() + n * 60_000);

describe("checkout concurrency", () => {
  let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
  let db: Database;
  let ctx: AdminContext;
  let people = 0;

  async function apply() {
    const n = ++people;
    const { reference } = await submitApplication(
      { db, clientId: randomUUID(), now: applied },
      {
        submissionKey: randomUUID(),
        intakeSlug: "eastleigh-intake",
        programmeSlug: "beauty-training-programme",
        fullName: "Test Applicant",
        phone: `+2547${String(20_000_000 + n)}`,
        email: `checkout${n}@example.test`,
        privacyNoticeVersion: "checkout-test",
        privacyAcknowledged: true,
      },
    );
    const [row] = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.reference, reference));
    return row;
  }
  const attemptsOf = (applicationId: string) =>
    db
      .select()
      .from(schema.paymentAttempts)
      .where(eq(schema.paymentAttempts.applicationId, applicationId))
      .orderBy(asc(schema.paymentAttempts.createdAt));
  const statuses = async (applicationId: string) =>
    (await attemptsOf(applicationId)).map((a) => a.status);
  const paymentsOf = (applicationId: string) =>
    db.select().from(schema.payments).where(eq(schema.payments.applicationId, applicationId));
  const issuesOf = async (applicationId: string) =>
    (
      await db
        .select()
        .from(schema.reconciliationIssues)
        .where(eq(schema.reconciliationIssues.applicationId, applicationId))
    ).map((i) => i.kind);
  const feeOf = async (applicationId: string) =>
    (
      await db
        .select()
        .from(schema.feeObligations)
        .where(eq(schema.feeObligations.applicationId, applicationId))
    )[0];

  /* Delivers Paystack's charge.success for a reference, as the webhook route does. */
  async function webhook(paystack: PaystackClient, reference: string, now: Date) {
    const body = {
      event: "charge.success",
      data: { id: Math.floor(Math.random() * 1e12), reference, status: "success" },
    };
    const event = await storeEvent(db, body, Buffer.from(JSON.stringify(body)));
    await processEvent(db, paystack, event!, now);
  }

  /* Waits until another session is blocked on a lock in this database. */
  async function untilBlocked() {
    for (let i = 0; i < 2_000; i++) {
      const { rows } = await temporary.pool.query(
        "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
      );
      if (rows.length) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error("nothing waited for the lock");
  }

  beforeAll(async () => {
    temporary = await createTemporaryDatabase(12);
    db = temporary.db;
    ctx = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(ctx);
    await publishIntake(ctx, setup.intake.id);
    await updateSetting(ctx, "applications.privacyNoticeVersion", "checkout-test");
    await updateSetting(ctx, "applications.privacyNoticeUrl", "https://academy.example.test/p");
  });
  afterAll(() => temporary?.drop());

  it("opens no second checkout when the first payment is confirmed after the fee was read as unpaid", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    await startCheckout(db, paystack, application, minutes(1));
    const [first] = await attemptsOf(application.id);

    // The payment's transaction holds the application; the applicant's new
    // request has read the fee as unpaid and waits for it.
    let second!: Promise<unknown>;
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`select 1 from applications where id = ${application.id} for no key update`,
      );
      second = startCheckout(db, paystack, application, minutes(40));
      second.catch(() => {});
      await untilBlocked();
      fake.settle(first.reference);
      const [current] = await tx
        .select()
        .from(schema.paymentAttempts)
        .where(eq(schema.paymentAttempts.id, first.id));
      expect(await verifyAttempt(tx, paystack, current, minutes(40))).toBe("succeeded");
    });
    expect(await second).toEqual({ status: "paid" });
    expect(await statuses(application.id)).toEqual(["succeeded"]);
    expect(fake.transactions.size).toBe(1);
  });

  it("does not hand out a new checkout when an earlier one is paid while Paystack creates it", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    await startCheckout(db, paystack, application, minutes(1));
    const [first] = await attemptsOf(application.id);
    const during: PaystackClient = {
      ...paystack,
      async initialize(input) {
        const created = await paystack.initialize(input);
        fake.settle(first.reference);
        await webhook(paystack, first.reference, minutes(40));
        return created;
      },
    };
    expect(await startCheckout(db, during, application, minutes(40))).toEqual({ status: "paid" });
    const attempts = await attemptsOf(application.id);
    expect(attempts.map((a) => a.status)).toEqual(["succeeded", "abandoned"]);
    expect(attempts[1].checkoutUrl).toBeNull();
    expect(await paymentsOf(application.id)).toHaveLength(1);
    expect(await issuesOf(application.id)).toEqual([]);
  });

  it("does not hand out a checkout for an application closed while Paystack creates it", async () => {
    const application = await apply();
    const paystack = new FakePaystack().client();
    const during: PaystackClient = {
      ...paystack,
      async initialize(input) {
        const created = await paystack.initialize(input);
        await withdrawApplication(ctx, { applicationId: application.id, reason: "Asked to." });
        return created;
      },
    };
    await expect(startCheckout(db, during, application, minutes(1))).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await statuses(application.id)).toEqual(["abandoned"]);
  });

  it("opens one checkout for simultaneous requests, before and after an earlier one was given up", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    for (const [at, expected] of [
      [minutes(1), 1],
      [minutes(40), 2],
    ] as const) {
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () => startCheckout(db, paystack, application, at)),
      );
      const offered = new Set(
        results.flatMap((r) => (r.status === "fulfilled" ? [JSON.stringify(r.value)] : [])),
      );
      expect(offered.size).toBe(1);
      for (const r of results) {
        if (r.status === "rejected") {
          expect(r.reason).toMatchObject({
            code: "conflict",
            details: { reason: "payment_processing" },
          });
        }
      }
      expect(fake.transactions.size).toBe(expected);
      // Asked again, the same checkout is offered.
      const again = await startCheckout(db, paystack, application, at);
      expect([...offered]).toEqual([JSON.stringify(again)]);
    }
    expect(await statuses(application.id)).toEqual(["abandoned", "pending"]);
  });

  it("confirms an earlier checkout before offering the current one again", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    await startCheckout(db, paystack, application, minutes(1));
    await startCheckout(db, paystack, application, minutes(40));
    const [first] = await attemptsOf(application.id);
    // Paid in the old tab; its webhook has not arrived.
    fake.settle(first.reference);
    expect(await startCheckout(db, paystack, application, minutes(41))).toEqual({ status: "paid" });
    expect((await feeOf(application.id)).status).toBe("settled");
  });

  it("records both payments, and tells staff, when two issued checkouts are paid at once", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    await startCheckout(db, paystack, application, minutes(1));
    await startCheckout(db, paystack, application, minutes(40));
    const attempts = await attemptsOf(application.id);
    for (const a of attempts) fake.settle(a.reference);
    // Each webhook delivered three times, all together, and late.
    await Promise.all(
      attempts.flatMap((a) =>
        Array.from({ length: 3 }, () => webhook(paystack, a.reference, minutes(200))),
      ),
    );
    expect(await statuses(application.id)).toEqual(["succeeded", "succeeded"]);
    const paid = await paymentsOf(application.id);
    expect(paid).toHaveLength(2);
    const allocations = (await db.select().from(schema.paymentAllocations)).filter((a) =>
      paid.some((p) => p.id === a.paymentId),
    );
    expect(allocations).toHaveLength(1);
    expect(allocations[0].amountMinor).toBe((await feeOf(application.id)).amountMinor);
    expect(await issuesOf(application.id)).toEqual(["duplicate_success"]);
    expect(await startCheckout(db, paystack, application, minutes(201))).toEqual({
      status: "paid",
    });
  });

  it("keeps a confirmed payment when a slower check of the same attempt answers late", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    await startCheckout(db, paystack, application, minutes(1));
    const [attempt] = await attemptsOf(application.id);
    const slow: PaystackClient = {
      ...paystack,
      async verify(reference) {
        const before = await paystack.verify(reference);
        fake.settle(reference);
        await webhook(paystack, reference, minutes(50));
        return before; // "abandoned", read before the payment
      },
    };
    expect(await verifyAttempt(db, slow, attempt, minutes(50))).toBe("succeeded");
    expect(await statuses(application.id)).toEqual(["succeeded"]);
    expect(await startCheckout(db, slow, application, minutes(51))).toEqual({ status: "paid" });
  });

  it("keeps a new checkout's address when a check runs while Paystack creates it", async () => {
    const application = await apply();
    const fake = new FakePaystack();
    const paystack = fake.client();
    const during: PaystackClient = {
      ...paystack,
      async initialize(input) {
        const [attempt] = await attemptsOf(application.id);
        expect(await verifyAttempt(db, paystack, attempt, minutes(1))).toBe("initializing");
        const created = await paystack.initialize(input);
        expect(await verifyAttempt(db, paystack, attempt, minutes(1))).toBe("pending");
        return created;
      },
    };
    const offered = await startCheckout(db, during, application, minutes(1));
    expect(offered.status).toBe("redirect");
    expect(await startCheckout(db, paystack, application, minutes(2))).toEqual(offered);
  });

  it("recovers from Paystack failing and from a server that stopped mid-request", async () => {
    const fake = new FakePaystack();
    const paystack = fake.client();
    const stopped: PaystackClient = {
      ...paystack,
      initialize: () => Promise.reject(new Error("server stopped")),
    };

    const refused = await apply();
    fake.failInitialize = "rejected";
    await expect(startCheckout(db, paystack, refused, minutes(1))).rejects.toMatchObject({
      code: "unavailable",
    });
    fake.failInitialize = null;
    // Paystack refused, so no checkout exists: a retry works at once.
    expect((await startCheckout(db, paystack, refused, minutes(1))).status).toBe("redirect");

    for (const outcome of ["network", "stopped"] as const) {
      const application = await apply();
      fake.failInitialize = outcome === "network" ? "network" : null;
      const client = outcome === "network" ? paystack : stopped;
      await expect(startCheckout(db, client, application, minutes(1))).rejects.toThrow();
      fake.failInitialize = null;
      // A checkout may exist: not replaced until Paystack has had time to know.
      await expect(startCheckout(db, paystack, application, minutes(2))).rejects.toMatchObject({
        details: { reason: "payment_processing" },
      });
      expect((await startCheckout(db, paystack, application, minutes(33))).status).toBe("redirect");
      expect(await statuses(application.id)).toEqual(["abandoned", "pending"]);
    }
  });

  it("cannot deadlock with a refund being recorded", async () => {
    const application = await apply();
    const paystack = new FakePaystack().client();
    let checkout!: Promise<{ status: string }>;
    // A refund holds the fee, then inserts an issue naming the application
    // (its foreign key takes FOR KEY SHARE on the application's row).
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '3s'`);
      await tx.execute(
        sql`select 1 from fee_obligations where application_id = ${application.id} for update`,
      );
      checkout = startCheckout(db, paystack, application, minutes(1));
      checkout.catch(() => {});
      await untilBlocked();
      await tx.execute(sql`select 1 from applications where id = ${application.id} for key share`);
    });
    expect((await checkout).status).toBe("redirect");
  });
});
