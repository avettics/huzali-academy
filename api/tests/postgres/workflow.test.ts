import { randomUUID } from "node:crypto";

import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTrainingClass } from "@/modules/academy/classes";
import type { AdminContext } from "@/auth/admin-context";
import { createEdition } from "@/modules/academy/editions";
import { setFee } from "@/modules/academy/fees";
import { assignProgramme, createIntake, publishIntake } from "@/modules/academy/intakes";
import { createLocation } from "@/modules/academy/locations";
import { createProgramme } from "@/modules/academy/programmes";
import { getPublicIntake } from "@/modules/academy/public-intakes";
import { submitApplication } from "@/modules/admissions/public";
import { acceptApplication, getApplication, startReview } from "@/modules/admissions/review";
import { assignClass, enrollApplicant } from "@/modules/enrollment/enrollments";
import { getApplicationBalance } from "@/modules/finance/payments";
import * as schema from "@/database/schema";
import type { Database } from "@/database/types";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, signInAdmin } from "../support/db";
import { expectCode } from "../support/expect";
import { payRegistrationFee } from "../support/paystack";
import { createTemporaryDatabase, testDatabaseUrl } from "../support/postgres";

/*
 * The whole operational workflow, through the services the dashboard and the
 * public form will call, on a real PostgreSQL server in an isolated
 * temporary database. Skipped unless TEST_DATABASE_URL is set.
 */
const during = new Date("2026-12-20T09:00:00Z");

describe.skipIf(!testDatabaseUrl)("operational workflow on real PostgreSQL", () => {
  let temporary: Awaited<ReturnType<typeof createTemporaryDatabase>>;
  let db: Database;
  let admin: AdminContext;

  beforeAll(async () => {
    temporary = await createTemporaryDatabase(5);
    db = temporary.db;
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
  }, 120_000);

  afterAll(async () => {
    await temporary?.drop();
  });

  it("runs from intake set-up to an enrolled, paid-up student", async () => {
    // 1. Configuration, all through admin services.
    const location = await createLocation(admin, {
      name: "Workflow Centre",
      slug: "workflow-centre",
      city: "Nairobi",
      timeZone: "Africa/Nairobi",
    });
    const programme = await createProgramme(admin, {
      name: "Workflow Programme",
      slug: "workflow-programme",
    });
    const edition = await createEdition(admin, {
      name: "Workflow Edition",
      slug: "workflow-edition",
      sequence: 1,
    });
    const intake = await createIntake(admin, {
      editionId: edition.id,
      locationId: location.id,
      name: "Workflow Intake",
      slug: "workflow-intake",
      enrollmentOpensOn: "2026-12-14",
      enrollmentClosesOn: "2027-01-31",
    });
    const offering = await assignProgramme(admin, intake.id, {
      programmeId: programme.id,
      capacity: 2,
    });
    await setFee(admin, {
      intakeId: intake.id,
      kind: "registration",
      amount: "1,500",
    });
    await setFee(admin, {
      intakeId: intake.id,
      kind: "tuition",
      amount: "20,000",
    });
    const trainingClass = await createTrainingClass(admin, offering.id, {
      name: "Morning",
      capacity: 1,
    });
    await updateSetting(admin, "applications.privacyNoticeVersion", "workflow-notice");
    await updateSetting(
      admin,
      "applications.privacyNoticeUrl",
      "https://academy.example.test/privacy",
    );

    expect(await getPublicIntake(db, "workflow-intake", { now: during })).toBeNull(); // draft is private
    await publishIntake(admin, intake.id);
    const published = await getPublicIntake(db, "workflow-intake", { now: during });
    expect(published?.programmes[0].registrationFee).toEqual({
      amountMinor: 150_000,
      currency: "KES",
    });

    // 2. A public application, no account.
    const applicant = {
      submissionKey: randomUUID(),
      intakeSlug: "workflow-intake",
      programmeSlug: "workflow-programme",
      fullName: "Wanjiru Otieno",
      phone: "0722 000 111",
      email: "wanjiru@example.test",
      privacyNoticeVersion: "workflow-notice",
      privacyAcknowledged: true,
    };
    const submitted = await submitApplication(
      { db, clientId: "198.51.100.10", now: during },
      applicant,
    );
    expect(submitted.registrationFee).toEqual({
      amountMinor: 150_000,
      currency: "KES",
      dueMinor: 150_000,
      state: "unpaid",
    });
    const [application] = await db
      .select()
      .from(schema.applications)
      .where(eq(schema.applications.reference, submitted.reference));

    // 3. Registration payment: hosted checkout, verified with (mocked) Paystack.
    await payRegistrationFee(db, application.id);

    // 4. Review and acceptance (charges tuition).
    await startReview(admin, { applicationId: application.id });
    expect((await getApplication(admin, application.id)).application.fullName).toBe(
      "Wanjiru Otieno",
    );
    await acceptApplication(admin, { applicationId: application.id });

    // 5. Enrolment and class assignment.
    const enrollment = await enrollApplicant(admin, {
      applicationId: application.id,
    });
    await assignClass(admin, {
      enrollmentId: enrollment.id,
      trainingClassId: trainingClass.id,
    });

    // Financial records: registration settled by the verified payment,
    // tuition outstanding, nothing over-allocated.
    const balance = await getApplicationBalance(admin, application.id);
    expect(
      balance.obligations.map((o) => [o.kind, o.status, o.paidMinor, o.outstandingMinor]),
    ).toEqual([
      ["registration", "settled", 150_000, 0],
      ["tuition", "outstanding", 0, 2_000_000],
    ]);
    expect(balance.totals.KES).toEqual({
      outstandingMinor: 2_000_000,
      creditMinor: 0,
      refundedMinor: 0,
    });
    const [payment] = await db.select().from(schema.payments);
    expect(payment).toMatchObject({
      status: "confirmed",
      source: "provider",
      provider: "paystack",
      amountMinor: 150_000,
    });

    // Capacity: the class holds one, the programme two.
    const others = [];
    for (const n of [1, 2]) {
      const other = await submitApplication(
        { db, clientId: `198.51.100.${20 + n}`, now: during },
        {
          ...applicant,
          submissionKey: randomUUID(),
          fullName: `Other Applicant ${n}`,
          phone: `0722 000 20${n}`,
          email: `other${n}@example.test`,
        },
      );
      const [row] = await db
        .select()
        .from(schema.applications)
        .where(eq(schema.applications.reference, other.reference));
      await payRegistrationFee(db, row.id);
      await acceptApplication(admin, { applicationId: row.id });
      others.push(row.id);
    }
    await expectCode(
      enrollApplicant(admin, {
        applicationId: others[0],
        trainingClassId: trainingClass.id,
      }),
      "conflict",
    ); // class full
    await enrollApplicant(admin, { applicationId: others[0] });
    await expectCode(enrollApplicant(admin, { applicationId: others[1] }), "conflict"); // programme full
    // Full: no longer taking applications, so the intake leaves the website.
    expect(await getPublicIntake(db, "workflow-intake", { now: during })).toBeNull();

    // Audit: every step recorded, in order, without personal data.
    const audit = await db.select().from(schema.auditEvents).orderBy(asc(schema.auditEvents.id));
    const firstApplicant = audit
      .filter((e) => e.entityId === application.id || e.data.applicationId === application.id)
      .map((e) => `${e.actorKind}:${e.action}`);
    expect(firstApplicant).toEqual([
      "public:application.submitted",
      "system:payment.received",
      "admin:application.under_review",
      "admin:application.viewed",
      "admin:application.accepted",
      "admin:enrollment.created",
    ]);
    expect(audit.map((e) => e.action)).toEqual(
      expect.arrayContaining([
        "location.created",
        "intake.status_changed",
        "fee.set",
        "payment.received",
        "enrollment.class_assigned",
        "setting.updated",
      ]),
    );
    expect(JSON.stringify(audit.map((e) => e.data))).not.toMatch(/Wanjiru|Otieno|722000|wanjiru@/i);
  });
});
