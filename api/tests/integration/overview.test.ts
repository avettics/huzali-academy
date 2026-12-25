import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { publishIntake, updateIntakeSettings } from "@/modules/academy/intakes";
import { enrollApplicant } from "@/modules/enrollment/enrollments";
import { amountDue } from "@/modules/finance/obligations";
import { recordRefund } from "@/modules/payments/refunds";
import { submitApplication } from "@/modules/admissions/public";
import { acceptApplication, startReview } from "@/modules/admissions/review";
import { submitEnquiry } from "@/modules/enquiries/public";
import { getOverview } from "@/modules/overview/overview";
import { updateSetting } from "@/modules/settings/settings";
import { applications, feeObligations, payments } from "@/database/schema";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { expectCode } from "../support/expect";
import { payRegistrationFee } from "../support/paystack";

/* 20 December 2026, 12:00 in Nairobi: inside the Eastleigh window. */
const during = new Date("2026-12-20T09:00:00Z");

describe("dashboard overview", () => {
  it("summarises admissions, payments, intakes, enrolments and enquiries, each only with its permission", async () => {
    const { db } = await createTestDatabase();
    const admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(admin);
    await publishIntake(admin, setup.intake.id);
    await updateSetting(admin, "applications.privacyNoticeVersion", "v1");
    await updateSetting(
      admin,
      "applications.privacyNoticeUrl",
      "https://academy.example.test/privacy",
    );

    const submit = (n: number) =>
      submitApplication(
        { db, clientId: `198.51.100.${n}`, now: new Date(during.getTime() + n * 60_000) },
        {
          submissionKey: randomUUID(),
          intakeSlug: "eastleigh-intake",
          programmeSlug: "beauty-training-programme",
          fullName: `Applicant ${n}`,
          phone: `07120000${10 + n}`,
          email: `applicant${n}@example.test`,
          privacyNoticeVersion: "v1",
          privacyAcknowledged: true,
        },
      );
    const first = await submit(1);
    await submit(2);
    const [row] = await db
      .select()
      .from(applications)
      .where(eq(applications.reference, first.reference));
    await startReview(admin, { applicationId: row.id });
    await payRegistrationFee(db, row.id);
    await acceptApplication(admin, { applicationId: row.id });
    await submitEnquiry(
      { db, clientId: "198.51.100.9", now: during },
      {
        submissionKey: randomUUID(),
        kind: "partnership",
        fullName: "Partner Person",
        email: "partner@example.test",
        organisation: "Example Org",
        message: "We would like to sponsor a cohort.",
        privacyNoticeVersion: "v1",
        privacyAcknowledged: true,
      },
    );

    const overview = await getOverview(admin, new Date(during.getTime() + 60 * 60_000));
    expect(overview.admissions).toMatchObject({
      new: 1,
      underReview: 0,
      accepted: 1,
      awaitingDecision: 1,
      lastSevenDays: 2,
    });
    expect(overview.admissions!.recent.map((r) => r.fullName)).toEqual([
      "Applicant 2",
      "Applicant 1",
    ]);
    expect(overview.payments).toMatchObject({ inProgress: 0, openIssues: 0 });
    expect(overview.payments!.lastThirtyDays).toEqual([
      expect.objectContaining({ currency: "KES", payments: 1 }),
    ]);
    expect(overview.enrollments).toEqual({
      active: 0,
      pending: 0,
      deferred: 0,
      awaitingEnrolment: 1,
    });
    expect(overview.enquiries).toMatchObject({ newPartnership: 1, newContact: 0 });
    expect(overview.enquiries!.recent).toEqual([
      expect.objectContaining({ kind: "partnership", fullName: "Partner Person", status: "new" }),
    ]);
    expect(overview.intakes!.published).toEqual([
      expect.objectContaining({ id: setup.intake.id, applications: 2, window: "open" }),
    ]);

    // Parts outside an administrator's permissions are left out, not zeroed.
    const reader = await signInAdmin(db, ["academy.applications.read"]);
    const limited = await getOverview({ db, actor: reader.actor }, during);
    expect(limited.admissions).not.toBeNull();
    expect(limited.payments).toBeNull();
    expect(limited.intakes).toBeNull();
    const nobody = await signInAdmin(db, []);
    expect(await getOverview({ db, actor: nobody.actor }, during)).toEqual({
      admissions: null,
      payments: null,
      intakes: null,
      enrollments: null,
      enquiries: null,
    });
    await expectCode(getOverview({ db, actor: null }, during), "unauthenticated");
  });

  it("reports money per currency on a cash basis, fees still owed and places taken", async () => {
    const { db } = await createTestDatabase();
    const admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    const setup = await configureEastleigh(admin);
    await updateIntakeSettings(admin, setup.intake.id, { capacity: 20 });
    await publishIntake(admin, setup.intake.id);
    await updateSetting(admin, "applications.privacyNoticeVersion", "v1");
    await updateSetting(
      admin,
      "applications.privacyNoticeUrl",
      "https://academy.example.test/privacy",
    );

    const ids: string[] = [];
    for (const n of [1, 2, 3, 4]) {
      const submitted = await submitApplication(
        { db, clientId: `198.51.100.${n}`, now: new Date(during.getTime() + n * 60_000) },
        {
          submissionKey: randomUUID(),
          intakeSlug: "eastleigh-intake",
          programmeSlug: "beauty-training-programme",
          fullName: `Applicant ${n}`,
          phone: `07120000${10 + n}`,
          email: `applicant${n}@example.test`,
          privacyNoticeVersion: "v1",
          privacyAcknowledged: true,
        },
      );
      const [row] = await db
        .select()
        .from(applications)
        .where(eq(applications.reference, submitted.reference));
      ids.push(row.id);
    }
    const [partly, fully, enrolled] = ids; // the fourth never pays
    for (const id of [partly, fully, enrolled]) await payRegistrationFee(db, id);
    await startReview(admin, { applicationId: enrolled });
    await acceptApplication(admin, { applicationId: enrolled });
    await enrollApplicant(admin, {
      applicationId: enrolled,
      trainingClassId: setup.trainingClass.id,
    });

    const paymentOf = async (applicationId: string) =>
      (await db.select().from(payments).where(eq(payments.applicationId, applicationId)))[0];
    const refund = async (applicationId: string, id: string, amountMinor: number) => {
      const payment = await paymentOf(applicationId);
      await recordRefund(
        db,
        payment.id,
        {
          id,
          transactionId: payment.providerTransactionId,
          transactionReference: null,
          amountMinor,
          currency: "KES",
          status: "processed",
          domain: "test",
          disputeId: null,
          refundedAt: new Date(during.getTime() + 2 * 60 * 60_000),
        },
        new Date(during.getTime() + 2 * 60 * 60_000),
      );
    };
    await refund(partly, "rf-partial", 400_000);
    await refund(fully, "rf-full", 999_900);
    expect((await paymentOf(fully)).status).toBe("refunded");
    expect((await paymentOf(partly)).status).toBe("confirmed");

    const overview = await getOverview(admin, new Date(during.getTime() + 3 * 60 * 60_000));
    // Received counts all three payments (the fully refunded one included);
    // refunds are counted once, separately; net is received less refunded.
    expect(overview.payments!.cashLastThirtyDays).toEqual([
      {
        currency: "KES",
        receivedMinor: 3 * 999_900,
        payments: 3,
        refundedMinor: 400_000 + 999_900,
        refunds: 2,
        netMinor: 3 * 999_900 - 400_000 - 999_900,
      },
    ]);
    // The existing figure is unchanged: confirmed payments only.
    expect(overview.payments!.lastThirtyDays).toEqual([
      { currency: "KES", amountMinor: 2 * 999_900, payments: 2 },
    ]);

    // Fees still owed agree with amountDue() for every registration fee.
    const fees = await db
      .select()
      .from(feeObligations)
      .where(eq(feeObligations.kind, "registration"));
    const dues = await Promise.all(fees.map((fee) => amountDue(db, fee)));
    const owing = dues.filter((due) => due > 0);
    expect(owing.length).toBeGreaterThan(0);
    expect(overview.payments!.outstandingRegistration).toEqual([
      { currency: "KES", amountMinor: owing.reduce((a, b) => a + b, 0), fees: owing.length },
    ]);

    expect(overview.intakes!.published).toEqual([
      expect.objectContaining({
        id: setup.intake.id,
        applications: 4,
        capacity: 20,
        placesTaken: 1,
      }),
    ]);

    // Without the payments permission none of these figures are returned.
    const reader = await signInAdmin(db, ["academy.intakes.manage"]);
    const limited = await getOverview({ db, actor: reader.actor }, during);
    expect(limited.payments).toBeNull();
    expect(limited.intakes!.published[0]).toMatchObject({ capacity: 20, placesTaken: 1 });
  });
});
