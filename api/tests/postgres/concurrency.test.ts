import { randomUUID } from "node:crypto";

import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { publishIntake, updateOffering } from "@/modules/academy/intakes";
import type { AdminContext } from "@/auth/admin-context";
import { suspendAdmin } from "@/modules/administrators/admins";
import { inviteAdmin } from "@/modules/administrators/invitations";
import { resolveActor } from "@/auth/actor";
import { submitApplication } from "@/modules/admissions/public";
import { acceptApplication } from "@/modules/admissions/review";
import { assignClass, enrollApplicant } from "@/modules/enrollment/enrollments";
import { startCheckout, verifyAttempt } from "@/modules/payments/online";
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
  return isAppError(result.reason) ? result.reason.code : String(result.reason);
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
