import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { setTrainingClassStatus } from "@/modules/academy/classes";
import type { AdminContext } from "@/auth/admin-context";
import { setEditionStatus } from "@/modules/academy/editions";
import { setFee, withdrawFee } from "@/modules/academy/fees";
import {
  assignProgramme,
  cancelIntake,
  closeIntake,
  createIntake,
  getIntakeForAdmin,
  publishIntake,
  removeOffering,
  suspendIntake,
  transitionIntake,
  updateIntakeSettings,
  updateOffering,
} from "@/modules/academy/intakes";
import { archiveLocation, createLocation, updateLocation } from "@/modules/academy/locations";
import {
  addCurriculumModule,
  archiveProgramme,
  getProgramme,
  reorderCurriculumModules,
} from "@/modules/academy/programmes";
import { getPublicIntake, listPublicIntakes } from "@/modules/academy/public-intakes";
import { applications, auditEvents, enrollments, feeDefinitions, people } from "@/database/schema";
import type { Database } from "@/database/types";
import { isAppError } from "@/shared/errors";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";

async function errorCode(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  return isAppError(error) ? error.code : error;
}

const during = new Date("2027-01-10T09:00:00Z");

describe("Eastleigh intake configured through the services", () => {
  let db: Database;
  let ctx: AdminContext;
  let setup: Awaited<ReturnType<typeof configureEastleigh>>;

  beforeAll(async () => {
    ({ db } = await createTestDatabase());
    ctx = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    setup = await configureEastleigh(ctx);
  });

  it("stores exact values with the intake's time zone", () => {
    expect(setup.intake).toMatchObject({
      timeZone: "Africa/Nairobi",
      enrollmentOpensOn: "2026-12-14",
      enrollmentClosesOn: "2027-01-31",
      status: "draft",
      capacity: null,
    });
    expect(setup.registrationFee).toMatchObject({
      amountMinor: 999_900,
      currency: "KES",
      status: "active",
      offeringId: null,
    });
  });

  it("keeps drafts off the public website", async () => {
    expect(await listPublicIntakes(db, { now: during })).toEqual([]);
    expect(await getPublicIntake(db, "eastleigh-intake", { now: during })).toBeNull();
  });

  it("publishes, then lists the intake only within its dates, by the server's clock", async () => {
    await publishIntake(ctx, setup.intake.id);
    const before = await getPublicIntake(db, "eastleigh-intake", {
      now: new Date("2026-12-13T20:59:59Z"),
    });
    const open = await getPublicIntake(db, "eastleigh-intake", {
      now: new Date("2026-12-13T21:00:00Z"),
    });
    const lastMoment = await getPublicIntake(db, "eastleigh-intake", {
      now: new Date("2027-01-31T20:59:59Z"),
    });
    const after = await getPublicIntake(db, "eastleigh-intake", {
      now: new Date("2027-01-31T21:00:00Z"),
    });
    expect([before, open, lastMoment, after].map((i) => i?.slug ?? null)).toEqual([
      null,
      "eastleigh-intake",
      "eastleigh-intake",
      null,
    ]);
    expect(await listPublicIntakes(db, { now: new Date("2027-01-31T21:00:00Z") })).toEqual([]);
  });

  it("exposes only approved public fields, with tuition not yet determined", async () => {
    const intake = await getPublicIntake(db, "eastleigh-intake", { now: during });
    expect(intake).toEqual({
      slug: "eastleigh-intake",
      name: "Eastleigh Intake",
      edition: "3rd Edition",
      location: { name: "Eastleigh", area: "Eastleigh", city: "Nairobi" },
      timeZone: "Africa/Nairobi",
      applications: { opensOn: "2026-12-14", closesOn: "2027-01-31" },
      programmes: [
        {
          slug: "beauty-training-programme",
          name: "Beauty Training Programme",
          summary: "Shared training programme, subject to final confirmation.",
          registrationFee: { amountMinor: 999_900, currency: "KES" },
          tuitionFee: null,
        },
      ],
    });
    const text = JSON.stringify(intake);
    expect(text).not.toMatch(/capacity|placesTaken|"id"|status|email|phone/);
  });

  it("supersedes a fee instead of editing it, and keeps the history", async () => {
    await setFee(ctx, {
      intakeId: setup.intake.id,
      kind: "tuition",
      amount: "45,000",
    });
    const changed = await setFee(ctx, {
      intakeId: setup.intake.id,
      kind: "tuition",
      amount: "48000.00",
    });
    const same = await setFee(ctx, {
      intakeId: setup.intake.id,
      kind: "tuition",
      amount: "48,000",
    });
    expect(same.id).toBe(changed.id);
    const tuition = (
      await db.select().from(feeDefinitions).where(eq(feeDefinitions.kind, "tuition"))
    ).map((f) => [f.amountMinor, f.status]);
    expect(tuition).toEqual([
      [4_500_000, "superseded"],
      [4_800_000, "active"],
    ]);
    await withdrawFee(ctx, changed.id);
    expect(
      (await getPublicIntake(db, "eastleigh-intake", { now: during }))?.programmes[0].tuitionFee,
    ).toBeNull();
  });

  it("serialises concurrent fee changes so exactly one stays active", async () => {
    const amounts = ["10", "20", "30", "40", "50"];
    await Promise.all(
      amounts.map((amount) => setFee(ctx, { intakeId: setup.intake.id, kind: "tuition", amount })),
    );
    const active = (
      await db.select().from(feeDefinitions).where(eq(feeDefinitions.kind, "tuition"))
    ).filter((f) => f.status === "active");
    expect(active).toHaveLength(1);
  });

  it("hides a full intake, and refuses to shrink capacity below places taken", async () => {
    await updateIntakeSettings(ctx, setup.intake.id, { capacity: 1 });
    const [person] = await db.insert(people).values({ fullName: "Test Student" }).returning();
    const [application] = await db
      .insert(applications)
      .values({
        reference: "HZ-TEST-1",
        submissionKey: randomUUID(),
        personId: person.id,
        offeringId: setup.offering.id,
        status: "accepted",
        fullName: "Test Student",
        email: "student@example.test",
        phone: "+254700000002",
        privacyNoticeVersion: "test",
        consentedAt: new Date(),
      })
      .returning();
    await db.insert(enrollments).values({
      applicationId: application.id,
      personId: person.id,
      offeringId: setup.offering.id,
      trainingClassId: setup.trainingClass.id,
      status: "active",
    });
    expect(await getPublicIntake(db, "eastleigh-intake", { now: during })).toBeNull();
    await updateIntakeSettings(ctx, setup.intake.id, { capacity: null });
    expect(await errorCode(updateOffering(ctx, setup.offering.id, { capacity: 0 }))).toBe(
      "validation_failed",
    );
    await updateIntakeSettings(ctx, setup.intake.id, { capacity: 5 });
    expect(await errorCode(updateIntakeSettings(ctx, setup.intake.id, { capacity: 0 }))).toBe(
      "validation_failed",
    );
    expect((await getIntakeForAdmin(ctx, setup.intake.id)).offerings[0].placesTaken).toBe(1);
  });

  it("validates input on the server", async () => {
    const bad = [
      updateIntakeSettings(ctx, setup.intake.id, {
        enrollmentOpensOn: "2027-02-01",
      }),
      updateIntakeSettings(ctx, setup.intake.id, {
        enrollmentClosesOn: "31/01/2027",
      }),
      updateIntakeSettings(ctx, setup.intake.id, { timeZone: "Mars/Base" }),
      updateIntakeSettings(ctx, setup.intake.id, { enrollmentClosesOn: null }),
      updateIntakeSettings(ctx, setup.intake.id, { status: "published" }),
      setFee(ctx, {
        intakeId: setup.intake.id,
        kind: "registration",
        amount: "-1",
      }),
      setFee(ctx, {
        intakeId: setup.intake.id,
        kind: "registration",
        amount: "9.999",
      }),
      createLocation(ctx, {
        name: "X",
        slug: "Bad Slug",
        city: "Nairobi",
        timeZone: "Africa/Nairobi",
      }),
    ];
    for (const attempt of bad) expect(await errorCode(attempt)).toBe("validation_failed");
  });

  it("rejects duplicate slugs as conflicts", async () => {
    expect(
      await errorCode(
        createLocation(ctx, {
          name: "Again",
          slug: "eastleigh",
          city: "Nairobi",
          timeZone: "Africa/Nairobi",
        }),
      ),
    ).toBe("conflict");
    expect(
      await errorCode(
        assignProgramme(ctx, setup.intake.id, {
          programmeId: setup.programme.id,
        }),
      ),
    ).toBe("conflict");
  });

  it("enforces the intake lifecycle", async () => {
    expect(await errorCode(transitionIntake(ctx, setup.intake.id, "draft"))).toBe(
      "validation_failed",
    );
    await suspendIntake(ctx, setup.intake.id);
    expect(await getPublicIntake(db, "eastleigh-intake", { now: during })).toBeNull();
    await publishIntake(ctx, setup.intake.id);
    await closeIntake(ctx, setup.intake.id);
    expect(await getPublicIntake(db, "eastleigh-intake", { now: during })).toBeNull();
    expect(await errorCode(suspendIntake(ctx, setup.intake.id))).toBe("invalid_transition");
    await publishIntake(ctx, setup.intake.id);
    expect(await errorCode(removeOffering(ctx, setup.offering.id))).toBe("conflict");
    expect(await errorCode(archiveLocation(ctx, setup.location.id))).toBe("conflict");
    expect(await errorCode(archiveProgramme(ctx, setup.programme.id))).toBe("conflict");

    await cancelIntake(ctx, setup.intake.id);
    expect(await getPublicIntake(db, "eastleigh-intake", { now: during })).toBeNull();
    expect(await errorCode(publishIntake(ctx, setup.intake.id))).toBe("invalid_transition");
    expect(await errorCode(updateIntakeSettings(ctx, setup.intake.id, { name: "Renamed" }))).toBe(
      "conflict",
    );
    expect(
      await errorCode(
        setFee(ctx, {
          intakeId: setup.intake.id,
          kind: "registration",
          amount: "1",
        }),
      ),
    ).toBe("conflict");
  });

  it("refuses to publish an intake that is not ready", async () => {
    const intake = await createIntake(ctx, {
      editionId: setup.edition.id,
      locationId: setup.location.id,
      name: "Unready",
      slug: "unready",
    });
    const error = await publishIntake(ctx, intake.id).catch((e: unknown) => e);
    expect(isAppError(error, "conflict") && error.details?.problems).toEqual([
      "Set both enrollment dates.",
      "Offer at least one open, active programme.",
    ]);
  });

  it("manages curriculum modules and their order", async () => {
    const a = await addCurriculumModule(ctx, setup.programme.id, {
      title: "Foundations",
    });
    const b = await addCurriculumModule(ctx, setup.programme.id, {
      title: "Practical skills",
    });
    await reorderCurriculumModules(ctx, setup.programme.id, [b.id, a.id]);
    expect((await getProgramme(ctx, setup.programme.id)).modules.map((m) => m.title)).toEqual([
      "Practical skills",
      "Foundations",
    ]);
    expect(await errorCode(reorderCurriculumModules(ctx, setup.programme.id, [a.id]))).toBe(
      "validation_failed",
    );
  });

  it("enforces class and edition transitions", async () => {
    const fresh = await createLocation(ctx, {
      name: "Second",
      slug: "second",
      city: "Mombasa",
      timeZone: "Africa/Nairobi",
    });
    await updateLocation(ctx, fresh.id, { area: "Old Town" });
    await archiveLocation(ctx, fresh.id);
    expect(await errorCode(updateLocation(ctx, fresh.id, { name: "Edited" }))).toBe("conflict");
    expect(await errorCode(setEditionStatus(ctx, setup.edition.id, "completed"))).toBe(
      "invalid_transition",
    );
    // The class belongs to the now-cancelled intake, so it is frozen too.
    expect(await errorCode(setTrainingClassStatus(ctx, setup.trainingClass.id, "active"))).toBe(
      "conflict",
    );
  });

  it("audits every change with the administrator who made it", async () => {
    const events = await db.select().from(auditEvents);
    const actions = new Set(events.map((e) => e.action));
    for (const action of [
      "location.created",
      "edition.created",
      "intake.created",
      "programme.created",
      "intake.programme_assigned",
      "fee.set",
      "fee.withdrawn",
      "training_class.created",
      "intake.status_changed",
      "intake.settings_updated",
      "curriculum_module.reordered",
    ]) {
      expect(actions, action).toContain(action);
    }
    expect(events.every((e) => e.actorAdminId === ctx.actor?.adminUserId)).toBe(true);
    const feeEvent = events.find((e) => e.action === "fee.set" && e.data.kind === "registration");
    expect(feeEvent?.data).toMatchObject({
      amount: "9999.00",
      currency: "KES",
    });
  });
});
