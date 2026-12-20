import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import { setFee, withdrawFee } from "@/modules/academy/fees";
import { createProgramme } from "@/modules/academy/programmes";
import {
  assignProgramme,
  publishIntake,
  updateIntakeSettings,
  updateOffering,
} from "@/modules/academy/intakes";
import { createTrainingClass } from "@/modules/academy/classes";
import type { AdminContext } from "@/auth/admin-context";
import { getOwnApplication, submitApplication } from "@/modules/admissions/public";
import {
  acceptApplication,
  getApplication,
  listApplications,
  rejectApplication,
  startReview,
  withdrawApplication,
} from "@/modules/admissions/review";
import {
  assignClass,
  enrollApplicant,
  setEnrollmentStatus,
} from "@/modules/enrollment/enrollments";
import { listEnrollments, listOfferingClasses } from "@/modules/enrollment/queries";
import { getApplicationBalance, reversePayment, waiveObligation } from "@/modules/finance/payments";
import { redactClosedApplications } from "@/modules/admissions/retention";
import {
  applicationAccessTokens,
  applications,
  auditEvents,
  feeObligations,
  payments,
  people,
  rateLimitBuckets,
} from "@/database/schema";
import type { Database } from "@/database/types";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { expectCode } from "../support/expect";
import { payRegistrationFee } from "../support/paystack";

/* 20 December 2026, 12:00 in Nairobi: inside the Eastleigh window. */
const during = new Date("2026-12-20T09:00:00Z");
const NOTICE = "test-notice-v1";

let clients = 0;
const nextClient = () => `198.51.100.${++clients}`;
let phones = 0;
const nextPhone = () => `07${String(10_000_000 + ++phones * 7919).slice(-8)}`;
let emails = 0;
const nextEmail = () => `applicant${++emails}@example.test`;

describe("applications, payments and enrolment", () => {
  let db: Database;
  let admin: AdminContext;
  let setup: Awaited<ReturnType<typeof configureEastleigh>>;

  const form = (overrides: Record<string, unknown> = {}) => ({
    submissionKey: randomUUID(),
    intakeSlug: "eastleigh-intake",
    programmeSlug: "beauty-training-programme",
    fullName: "Amina Hassan",
    phone: nextPhone(),
    email: nextEmail(),
    privacyNoticeVersion: NOTICE,
    privacyAcknowledged: true,
    ...overrides,
  });
  const publicCtx = () => ({ db, clientId: nextClient(), now: during });

  async function submitAccepted(overrides: Record<string, unknown> = {}) {
    const values = form(overrides);
    const submitted = await submitApplication(publicCtx(), values);
    const [row] = await db
      .select()
      .from(applications)
      .where(eq(applications.reference, submitted.reference));
    // Acceptance needs the registration fee confirmed (mocked Paystack).
    await payRegistrationFee(db, row.id);
    await acceptApplication(admin, { applicationId: row.id });
    return { ...submitted, id: row.id, phone: values.phone };
  }

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    setup = await configureEastleigh(admin);
    await publishIntake(admin, setup.intake.id);
  });

  it("refuses applications until a privacy notice is configured", async () => {
    await expectCode(submitApplication(publicCtx(), form()), "conflict");
    await updateSetting(admin, "applications.privacyNoticeVersion", NOTICE);
    // Both the notice version and where to read it are required.
    await expectCode(submitApplication(publicCtx(), form()), "conflict");
    await expectCode(
      updateSetting(admin, "applications.privacyNoticeUrl", "http://insecure.example.test/p"),
      "validation_failed",
    );
    await updateSetting(
      admin,
      "applications.privacyNoticeUrl",
      "https://academy.example.test/privacy",
    );
    await expectCode(
      submitApplication(publicCtx(), form({ privacyNoticeVersion: "old" })),
      "validation_failed",
    );
    await expectCode(
      submitApplication(publicCtx(), form({ privacyAcknowledged: false })),
      "validation_failed",
    );
  });

  describe("with applications open", () => {
    beforeEach(async () => {
      await updateSetting(admin, "applications.privacyNoticeVersion", NOTICE);
      await updateSetting(
        admin,
        "applications.privacyNoticeUrl",
        "https://academy.example.test/privacy",
      );
    });

    it("submits three details without an account, charges registration, and audits without personal data", async () => {
      const values = form({
        fullName: "  Amina   Wanjiru  Hassan ",
        phone: "0712 345 678",
        email: " Amina@Example.test ",
      });
      const result = await submitApplication(publicCtx(), values);
      expect(result.reference).toMatch(/^HZ-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(result).toMatchObject({
        status: "submitted",
        programme: "Beauty Training Programme",
        intake: "Eastleigh Intake",
        registrationFee: {
          amountMinor: 999_900,
          dueMinor: 999_900,
          currency: "KES",
          state: "unpaid",
        },
      });
      expect(result.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const [row] = await db.select().from(applications);
      expect(row).toMatchObject({
        fullName: "Amina Wanjiru Hassan",
        phone: "+254712345678",
        email: "amina@example.test",
        personId: null, // no person record until accepted
        givenName: null,
        familyName: null,
        dateOfBirth: null,
      });
      expect(await db.select().from(people)).toHaveLength(0);
      // Only a hash of the token is stored.
      const [token] = await db.select().from(applicationAccessTokens);
      expect(token.tokenHash).toHaveLength(32);
      expect(token.tokenHash.toString("base64url")).not.toBe(result.accessToken);

      const [audit] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, "application.submitted"));
      expect(audit.actorKind).toBe("public");
      expect(JSON.stringify(audit.data)).not.toMatch(/Amina|Hassan|712345678|example/i);

      // Resubmitting the same form is harmless: same application, fresh token.
      const again = await submitApplication(publicCtx(), values);
      expect(again.reference).toBe(result.reference);
      expect(again.accessToken).not.toBe(result.accessToken);
      // The same key with other details is not a resubmission.
      await expectCode(
        submitApplication(publicCtx(), { ...values, fullName: "Someone Else" }),
        "conflict",
      );
      expect(await db.select().from(applications)).toHaveLength(1);
    });

    it("allows one live application per email and programme, and shared phones", async () => {
      const first = form({ email: "family@example.test", phone: "0712 000 111" });
      await submitApplication(publicCtx(), first);
      const duplicate = submitApplication(publicCtx(), {
        ...form({ email: "FAMILY@example.test" }),
      });
      await expectCode(duplicate, "conflict");
      // The refusal reveals nothing about the existing application.
      const message = await duplicate.catch((e: Error) => e.message);
      expect(message).not.toMatch(/HZ-|Amina|0712|submitted/);
      // Someone else sharing the phone (a family member) may apply.
      await submitApplication(
        publicCtx(),
        form({ email: "sibling@example.test", phone: "0712000111" }),
      );
      expect(await db.select().from(applications)).toHaveLength(2);
    });

    it("validates and normalises the three details", async () => {
      for (const bad of [
        { fullName: "" },
        { fullName: "A" },
        { fullName: "1234" },
        { fullName: "Amina\u0000Hassan" },
        { fullName: "x".repeat(201) },
        { phone: "12345" },
        { phone: "0712" },
        { phone: "+1 202 555 0199x" },
        { email: "not-an-email" },
        { email: undefined },
        { phone: undefined },
        { fullName: undefined },
      ]) {
        await expectCode(submitApplication(publicCtx(), form(bad)), "validation_failed");
      }
      // Extra personal fields are refused outright.
      for (const extra of [{ dateOfBirth: "2000-01-01" }, { gender: "f" }, { password: "x" }]) {
        await expectCode(submitApplication(publicCtx(), form(extra)), "validation_failed");
      }
      // Any script, apostrophes and hyphens; international numbers with +.
      const ok = await submitApplication(
        publicCtx(),
        form({ fullName: "Zaïnab O'Neil-Abdi", phone: "+254 712 345678" }),
      );
      expect(ok.status).toBe("submitted");
      const [row] = await db.select().from(applications);
      expect(row.phone).toBe("+254712345678");
    });

    it("follows the website's availability rules and selects the only programme", async () => {
      await expectCode(
        submitApplication({ ...publicCtx(), now: new Date("2026-12-13T20:59:59Z") }, form()),
        "conflict",
      );
      await expectCode(
        submitApplication(publicCtx(), form({ programmeSlug: "no-such-programme" })),
        "conflict",
      );
      await expectCode(
        submitApplication(publicCtx(), form({ intakeSlug: "no-such-intake" })),
        "conflict",
      );
      // One eligible programme: chosen automatically.
      const auto = await submitApplication(publicCtx(), form({ programmeSlug: undefined }));
      expect(auto.programme).toBe("Beauty Training Programme");

      // Two eligible programmes: the applicant must choose.
      const second = await createProgramme(admin, { name: "Nails", slug: "nails" });
      await assignProgramme(admin, setup.intake.id, { programmeId: second.id });
      await expectCode(
        submitApplication(publicCtx(), form({ programmeSlug: undefined })),
        "validation_failed",
      );
      const nails = await submitApplication(publicCtx(), form({ programmeSlug: "nails" }));
      expect(nails.programme).toBe("Nails");

      // No registration fee: not eligible.
      await withdrawFee(admin, setup.registrationFee.id);
      await expectCode(submitApplication(publicCtx(), form()), "conflict");
      await setFee(admin, { intakeId: setup.intake.id, kind: "registration", amount: "9,999" });

      await updateOffering(admin, setup.offering.id, { status: "closed" });
      await expectCode(submitApplication(publicCtx(), form()), "conflict");
      // Only the open programme remains, so it is selected automatically.
      expect(
        (await submitApplication(publicCtx(), form({ programmeSlug: undefined }))).programme,
      ).toBe("Nails");
    });

    it("rate-limits each client by configurable limits, storing no addresses", async () => {
      await updateSetting(admin, "rateLimits.applicationSubmissions", {
        limit: 2,
        windowMinutes: 10,
      });
      const ctx = publicCtx();
      await submitApplication(ctx, form());
      await submitApplication(ctx, form());
      await expectCode(submitApplication(ctx, form()), "rate_limited");
      // Another client is unaffected, and the window resets.
      await submitApplication(publicCtx(), form());
      await submitApplication({ ...ctx, now: new Date(during.getTime() + 11 * 60_000) }, form());
      const buckets = await db.select().from(rateLimitBuckets);
      expect(JSON.stringify(buckets)).not.toContain(ctx.clientId);
    });

    it("gives applicants access to their own application only through their token", async () => {
      const submitted = await submitApplication(publicCtx(), form());
      const own = await getOwnApplication(publicCtx(), submitted.accessToken);
      expect(own).toMatchObject({ reference: submitted.reference, status: "submitted" });
      expect(own).not.toHaveProperty("accessToken");
      expect(JSON.stringify(own)).not.toMatch(/Amina|example\.test|\+254/);

      for (const bad of [
        null,
        "",
        "x",
        submitted.reference,
        submitted.accessToken.slice(1) + "A",
      ]) {
        await expectCode(getOwnApplication(publicCtx(), bad), "unauthenticated");
      }
      // Expired 30 days after applications close (31 January 2027).
      await expectCode(
        getOwnApplication(
          { ...publicCtx(), now: new Date("2027-03-03T00:00:00Z") },
          submitted.accessToken,
        ),
        "unauthenticated",
      );
      expect(
        (
          await getOwnApplication(
            { ...publicCtx(), now: new Date("2027-03-01T00:00:00Z") },
            submitted.accessToken,
          )
        ).reference,
      ).toBe(submitted.reference);
    });

    it("reviews, accepts, charges tuition, and enrols only when required fees are paid", async () => {
      await setFee(admin, {
        intakeId: setup.intake.id,
        kind: "tuition",
        amount: "50,000",
      });
      const values = form({ email: "student@example.test" });
      const { reference } = await submitApplication(publicCtx(), values);
      const [row] = await db
        .select()
        .from(applications)
        .where(eq(applications.reference, reference));

      await startReview(admin, { applicationId: row.id });
      const viewer = await signInAdmin(db, ["academy.applications.read"]);
      await expectCode(
        acceptApplication({ db, actor: viewer.actor }, { applicationId: row.id }),
        "forbidden",
      );
      const detail = await getApplication({ db, actor: viewer.actor }, row.id);
      expect(detail.application.fullName).toBe("Amina Hassan");
      expect(detail.personMatch).toBeNull();
      expect(
        await db.select().from(auditEvents).where(eq(auditEvents.action, "application.viewed")),
      ).toHaveLength(1);

      // Staff may review an unpaid application but not accept it.
      const unpaid = acceptApplication(admin, { applicationId: row.id });
      await expectCode(unpaid, "conflict");
      await unpaid.catch((e) => expect(e.details).toEqual({ reason: "registration_fee_unpaid" }));
      await expectCode(enrollApplicant(admin, { applicationId: row.id }), "conflict");

      // The registration fee is paid online (mocked Paystack). Payment alone
      // never accepts: the application stays under review.
      await payRegistrationFee(db, row.id);
      const [paid] = await db.select().from(applications).where(eq(applications.id, row.id));
      expect(paid.status).toBe("under_review");

      await acceptApplication(admin, {
        applicationId: row.id,
        reason: "Meets criteria",
      });
      const [accepted] = await db.select().from(applications).where(eq(applications.id, row.id));
      expect(accepted.status).toBe("accepted");
      expect(accepted.personId).not.toBeNull();
      const obligations = await db
        .select()
        .from(feeObligations)
        .where(eq(feeObligations.applicationId, row.id));
      expect(obligations.map((o) => [o.kind, o.amountMinor]).sort()).toEqual([
        ["registration", 999_900],
        ["tuition", 5_000_000],
      ]);

      // Tuition stays owed; by default only registration is required to enrol.
      const balance = await getApplicationBalance(admin, row.id);
      expect(balance.totals.KES.outstandingMinor).toBe(5_000_000);
      const enrollment = await enrollApplicant(admin, {
        applicationId: row.id,
        trainingClassId: setup.trainingClass.id,
      });
      expect(enrollment.status).toBe("active");
      await expectCode(enrollApplicant(admin, { applicationId: row.id }), "conflict");
    });

    it("reverses payments without deleting history, and waives only unpaid fees", async () => {
      const { id: applicationId } = await submitAccepted();
      const [payment] = await db
        .select()
        .from(payments)
        .where(eq(payments.applicationId, applicationId));
      const [registration] = await db
        .select()
        .from(feeObligations)
        .where(eq(feeObligations.applicationId, applicationId));
      expect(registration.status).toBe("settled");
      await expectCode(
        waiveObligation(admin, { obligationId: registration.id }),
        "invalid_transition",
      );

      await reversePayment(admin, {
        paymentId: payment.id,
        reason: "Transfer recalled",
      });
      const balance = await getApplicationBalance(admin, applicationId);
      expect(balance.obligations[0]).toMatchObject({
        status: "outstanding",
        outstandingMinor: 999_900,
      });
      expect(await db.query.paymentAllocations.findMany()).toHaveLength(1); // kept, marked reversed
      await expectCode(reversePayment(admin, { paymentId: payment.id }), "invalid_transition");

      await waiveObligation(admin, {
        obligationId: registration.id,
        reason: "Scholarship",
      });
      expect((await getApplicationBalance(admin, applicationId)).totals.KES.outstandingMinor).toBe(
        0,
      );
    });

    it("accepts once the registration fee is waived, and audits the waiver", async () => {
      const { reference } = await submitApplication(publicCtx(), form());
      const [row] = await db
        .select()
        .from(applications)
        .where(eq(applications.reference, reference));
      await expectCode(acceptApplication(admin, { applicationId: row.id }), "conflict");
      const [registration] = await db
        .select()
        .from(feeObligations)
        .where(eq(feeObligations.applicationId, row.id));
      await waiveObligation(admin, { obligationId: registration.id, reason: "Scholarship" });
      await acceptApplication(admin, { applicationId: row.id });
      const [accepted] = await db.select().from(applications).where(eq(applications.id, row.id));
      expect(accepted.status).toBe("accepted");
      const actions = (
        await db.select().from(auditEvents).where(eq(auditEvents.entityId, registration.id))
      ).map((e) => e.action);
      expect(actions.some((a) => a.includes("waive"))).toBe(true);
    });

    it("rejecting or withdrawing cancels unpaid fees and frees places", async () => {
      const values = form();
      const { reference } = await submitApplication(publicCtx(), values);
      const [row] = await db
        .select()
        .from(applications)
        .where(eq(applications.reference, reference));
      await rejectApplication(admin, { applicationId: row.id });
      const [obligation] = await db.select().from(feeObligations);
      expect(obligation.status).toBe("cancelled");
      await expectCode(acceptApplication(admin, { applicationId: row.id }), "invalid_transition");
      // The same email may apply again once the earlier application is closed.
      await submitApplication(publicCtx(), {
        ...values,
        submissionKey: randomUUID(),
      });

      await updateSetting(admin, "enrollments.requiredPaidFees", []);
      await updateOffering(admin, setup.offering.id, { capacity: 1 });
      const first = await submitAccepted();
      const second = await submitAccepted();
      await enrollApplicant(admin, { applicationId: first.id });
      await expectCode(enrollApplicant(admin, { applicationId: second.id }), "conflict");
      await withdrawApplication(admin, { applicationId: first.id });
      await enrollApplicant(admin, { applicationId: second.id });
    });

    it("enforces intake, programme and class capacity, including on return from deferral", async () => {
      await updateSetting(admin, "enrollments.requiredPaidFees", []);
      await updateIntakeSettings(admin, setup.intake.id, { capacity: 2 });
      const smallClass = await createTrainingClass(admin, setup.offering.id, {
        name: "Small",
        capacity: 1,
      });
      const [a, b, c] = [await submitAccepted(), await submitAccepted(), await submitAccepted()];

      const ea = await enrollApplicant(admin, {
        applicationId: a.id,
        trainingClassId: smallClass.id,
      });
      await expectCode(
        enrollApplicant(admin, {
          applicationId: b.id,
          trainingClassId: smallClass.id,
        }),
        "conflict",
      );
      const eb = await enrollApplicant(admin, { applicationId: b.id });
      await expectCode(enrollApplicant(admin, { applicationId: c.id }), "conflict"); // intake full
      await expectCode(
        assignClass(admin, {
          enrollmentId: eb.id,
          trainingClassId: smallClass.id,
        }),
        "conflict",
      );

      await setEnrollmentStatus(admin, {
        enrollmentId: ea.id,
        status: "deferred",
      });
      await assignClass(admin, {
        enrollmentId: eb.id,
        trainingClassId: smallClass.id,
      });
      const ec = await enrollApplicant(admin, { applicationId: c.id });
      // Two places are taken again, so the deferred student cannot return yet.
      await expectCode(
        setEnrollmentStatus(admin, { enrollmentId: ea.id, status: "active" }),
        "conflict",
      );
      await setEnrollmentStatus(admin, {
        enrollmentId: ec.id,
        status: "withdrawn",
      });
      await expectCode(
        setEnrollmentStatus(admin, { enrollmentId: ea.id, status: "active" }),
        "conflict",
      ); // class full
      await assignClass(admin, { enrollmentId: ea.id, trainingClassId: null });
      await setEnrollmentStatus(admin, {
        enrollmentId: ea.id,
        status: "active",
      });
      await expectCode(
        setEnrollmentStatus(admin, { enrollmentId: ec.id, status: "active" }),
        "invalid_transition",
      );
    });

    it("lists applications for staff with programme, intake and payment state, and searches them", async () => {
      const a = await submitApplication(
        publicCtx(),
        form({ fullName: "Fatuma Ali", phone: "0722 111 222", email: "fatuma@example.test" }),
      );
      const b = await submitApplication(
        { ...publicCtx(), now: new Date(during.getTime() + 60_000) },
        form({ fullName: "Grace Otieno" }),
      );
      const [rowB] = await db
        .select()
        .from(applications)
        .where(eq(applications.reference, b.reference));
      await payRegistrationFee(db, rowB.id);

      const all = await listApplications(admin);
      expect(all.map((r) => r.reference)).toEqual([b.reference, a.reference]);
      expect(all[0]).toMatchObject({
        fullName: "Grace Otieno",
        programme: "Beauty Training Programme",
        intake: { id: setup.intake.id, name: "Eastleigh Intake" },
        registrationFee: { state: "paid", currency: "KES" },
      });
      expect(all[1].registrationFee).toMatchObject({ state: "unpaid" });

      const find = async (search: string) =>
        (await listApplications(admin, { search })).map((r) => r.reference);
      expect(await find("fatuma")).toEqual([a.reference]);
      expect(await find("FATUMA@EXAMPLE")).toEqual([a.reference]);
      expect(await find(a.reference.slice(3))).toEqual([a.reference]);
      // A local number finds the stored +254 form.
      expect(await find("0722 111")).toEqual([a.reference]);
      // LIKE wildcards are matched literally.
      expect(await find("%")).toEqual([]);
      expect(await listApplications(admin, { intakeId: randomUUID() })).toEqual([]);
      expect(await listApplications(admin, { status: ["accepted"] })).toEqual([]);

      const detail = await getApplication(admin, rowB.id);
      expect(detail.offering).toMatchObject({
        programme: "Beauty Training Programme",
        intake: { name: "Eastleigh Intake" },
      });
      expect(detail.decisions).toEqual([
        "start_review",
        "waitlist",
        "accept",
        "reject",
        "withdraw",
      ]);
      expect(detail.registrationFee).toMatchObject({ state: "paid" });
      expect(detail.history.map((h) => h.action)).toEqual(["application.submitted"]);
      expect(detail.application).not.toHaveProperty("submissionKey");

      await rejectApplication(admin, { applicationId: rowB.id, reason: "Test" });
      const closed = await getApplication(admin, rowB.id);
      expect(closed.decisions).toEqual([]);
      expect(closed.history.map((h) => h.action)).toEqual([
        "application.submitted",
        "application.rejected",
      ]);
    });

    it("lists enrolled students with their class, and the classes they can join", async () => {
      await updateSetting(admin, "enrollments.requiredPaidFees", []);
      const morning = await createTrainingClass(admin, setup.offering.id, {
        name: "Morning",
        capacity: 2,
      });
      const a = await submitAccepted({ fullName: "Neema Achieng" });
      const b = await submitAccepted({ fullName: "Wanjiru Kamau" });
      const first = await enrollApplicant(admin, {
        applicationId: a.id,
        trainingClassId: morning.id,
      });
      await enrollApplicant(admin, { applicationId: b.id });

      const options = await listOfferingClasses(admin, setup.offering.id);
      expect(options).toContainEqual(
        expect.objectContaining({
          id: morning.id,
          name: "Morning",
          capacity: 2,
          taken: 1,
          open: true,
        }),
      );

      const all = await listEnrollments(admin);
      expect(all).toHaveLength(2);
      const neema = all.find((e) => e.fullName === "Neema Achieng")!;
      expect(neema).toMatchObject({
        status: "active",
        programme: "Beauty Training Programme",
        application: { id: a.id, reference: a.reference },
        intake: { id: setup.intake.id },
        trainingClass: { id: morning.id, name: "Morning" },
      });
      expect(all.find((e) => e.fullName === "Wanjiru Kamau")!.trainingClass).toBeNull();
      expect((await listEnrollments(admin, { search: "neema" })).map((e) => e.id)).toEqual([
        first.id,
      ]);
      expect(await listEnrollments(admin, { status: ["completed"] })).toEqual([]);

      // The application shows its enrolment.
      expect((await getApplication(admin, a.id)).enrollment).toMatchObject({
        id: first.id,
        status: "active",
        className: "Morning",
      });

      // Reading needs the enrolment permission.
      const reader = await signInAdmin(db, ["academy.applications.read"]);
      await expectCode(listEnrollments({ db, actor: reader.actor }), "forbidden");
      await expectCode(
        listOfferingClasses({ db, actor: reader.actor }, setup.offering.id),
        "forbidden",
      );
    });

    it("never merges people: a matching email needs an administrator's choice", async () => {
      await updateSetting(admin, "enrollments.requiredPaidFees", []);
      const first = await submitAccepted({ email: "shared@example.test" });
      const [person] = await db.select().from(people);
      expect(person).toMatchObject({ fullName: "Amina Hassan", email: "shared@example.test" });

      // The same email in another intake's programme (here: another programme).
      const other = await createProgramme(admin, { name: "Nails", slug: "nails" });
      await assignProgramme(admin, setup.intake.id, { programmeId: other.id });
      const { reference } = await submitApplication(
        publicCtx(),
        form({ email: "shared@example.test", fullName: "Halima Hassan", programmeSlug: "nails" }),
      );
      const [second] = await db
        .select()
        .from(applications)
        .where(eq(applications.reference, reference));
      expect((await getApplication(admin, second.id)).personMatch).toEqual({
        id: person.id,
        fullName: "Amina Hassan",
      });
      await payRegistrationFee(db, second.id);
      await expectCode(acceptApplication(admin, { applicationId: second.id }), "conflict");
      await acceptApplication(admin, { applicationId: second.id, person: "new" });
      const [separate] = await db.select().from(applications).where(eq(applications.id, second.id));
      expect(separate.personId).not.toBe(first.id);
      expect(separate.personId).not.toBe(person.id);
      const created = await db.select().from(people).where(eq(people.id, separate.personId!));
      expect(created[0]).toMatchObject({ fullName: "Halima Hassan", email: null });
      const [audit] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.entityId, second.id));
      expect(audit).toBeDefined();
      await expectCode(
        startReview(admin, { applicationId: first.id, person: "existing" }),
        "validation_failed",
      );
    });

    it("redacts closed applications after the configured retention period only", async () => {
      const { reference } = await submitApplication(publicCtx(), form());
      const [row] = await db
        .select()
        .from(applications)
        .where(eq(applications.reference, reference));
      await rejectApplication(admin, { applicationId: row.id });
      await submitApplication(publicCtx(), form()); // still open: never redacted

      const later = new Date(Date.now() + 70 * 86_400_000);
      expect(await redactClosedApplications(db, later)).toEqual({
        redacted: 0,
      }); // no policy set
      await updateSetting(admin, "dataRetention.closedApplicationMonths", 2);
      expect(await redactClosedApplications(db, new Date())).toEqual({
        redacted: 0,
      });
      expect(await redactClosedApplications(db, later)).toEqual({
        redacted: 1,
      });

      const [redacted] = await db.select().from(applications).where(eq(applications.id, row.id));
      expect(redacted).toMatchObject({
        fullName: null,
        phone: null,
        email: null,
        reference,
      });
      expect(redacted.redactedAt).not.toBeNull();
      const open = await db.select().from(applications).where(eq(applications.status, "submitted"));
      expect(open[0].fullName).toBe("Amina Hassan");
      // The redacted application's access tokens are revoked.
      const tokens = await db
        .select()
        .from(applicationAccessTokens)
        .where(eq(applicationAccessTokens.applicationId, row.id));
      expect(tokens.every((t) => t.revokedAt)).toBe(true);
      const [audit] = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.action, "application.redacted"));
      expect(audit.actorKind).toBe("system");
    });
  });
});
