import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";

import type { AdminContext } from "@/auth/admin-context";
import { applications, enrollments, intakes, people } from "@/database/schema";
import type { Database } from "@/database/types";
import { setFee, withdrawFee } from "@/modules/academy/fees";
import {
  assignProgramme,
  createIntake,
  publishIntake,
  suspendIntake,
  transitionIntake,
  updateIntakeSettings,
  updateOffering,
} from "@/modules/academy/intakes";
import { createProgramme } from "@/modules/academy/programmes";
import {
  getPublicIntake,
  listPublicIntakes,
  listPublicProgrammes,
} from "@/modules/academy/public-intakes";
import { submitApplication } from "@/modules/admissions/public";
import { startCheckout } from "@/modules/payments/online";
import { updateSetting } from "@/modules/settings/settings";

import { ALL_PERMISSIONS, createTestDatabase, signInAdmin } from "../support/db";
import { configureEastleigh } from "../support/eastleigh";
import { expectCode } from "../support/expect";
import { FakePaystack } from "../support/paystack";

/*
 * What visitors see of each intake (`includeUnavailable`), against what the
 * API accepts. Eastleigh takes applications 14 December 2026 to 31 January
 * 2027, inclusive, in Nairobi (UTC+3). Paystack is MOCKED.
 */
const NOTICE = "test-notice-v1";
const SLUG = "eastleigh-intake";
const during = new Date("2027-01-10T09:00:00Z");
const beforeOpening = new Date("2026-12-13T20:59:59.999Z");
const opening = new Date("2026-12-13T21:00:00Z");
const lastMoment = new Date("2027-01-31T20:59:59.999Z");
const closing = new Date("2027-01-31T21:00:00Z");

describe("public intake visibility", () => {
  let db: Database;
  let admin: AdminContext;
  let setup: Awaited<ReturnType<typeof configureEastleigh>>;
  let n = 0;

  const seen = async (now = during, slug = SLUG) =>
    (await getPublicIntake(db, slug, { now, includeUnavailable: true }))?.availability ?? null;
  const active = async (now = during) => (await getPublicIntake(db, SLUG, { now }))?.slug ?? null;
  const apply = (now = during, intakeSlug = SLUG) => {
    n++;
    return submitApplication(
      { db, clientId: `client-${n}`, now },
      {
        submissionKey: randomUUID(),
        intakeSlug,
        programmeSlug: "beauty-training-programme",
        fullName: "Test Applicant",
        phone: `0712 000 ${String(100 + n)}`,
        email: `visitor${n}@example.test`,
        privacyNoticeVersion: NOTICE,
        privacyAcknowledged: true,
      },
    );
  };
  const applicationCount = async () => (await db.select().from(applications)).length;

  async function enrolSomeone(slug = SLUG, offeringId = setup.offering.id) {
    const { reference } = await apply(during, slug);
    const [application] = await db
      .select()
      .from(applications)
      .where(eq(applications.reference, reference));
    const [person] = await db.insert(people).values({ fullName: "Test Student" }).returning();
    await db
      .update(applications)
      .set({ personId: person.id })
      .where(eq(applications.id, application.id));
    await db.insert(enrollments).values({
      applicationId: application.id,
      personId: person.id,
      offeringId,
      status: "pending",
    });
  }

  async function anotherIntake(slug: string, opensOn: string, closesOn: string) {
    const intake = await createIntake(admin, {
      editionId: setup.edition.id,
      locationId: setup.location.id,
      name: slug,
      slug,
      enrollmentOpensOn: opensOn,
      enrollmentClosesOn: closesOn,
    });
    const offering = await assignProgramme(admin, intake.id, { programmeId: setup.programme.id });
    await setFee(admin, { intakeId: intake.id, kind: "registration", amount: "9,999" });
    await publishIntake(admin, intake.id);
    return { ...intake, offeringId: offering.id };
  }

  beforeEach(async () => {
    ({ db } = await createTestDatabase());
    admin = { db, actor: (await signInAdmin(db, ALL_PERMISSIONS)).actor };
    setup = await configureEastleigh(admin);
    await updateSetting(admin, "applications.privacyNoticeVersion", NOTICE);
    await updateSetting(admin, "applications.privacyNoticeUrl", "https://academy.example.test/p");
  });

  it("shows published and closed intakes; never draft, suspended or cancelled ones", async () => {
    expect(await seen()).toBeNull(); // draft
    await expectCode(apply(), "conflict");
    await publishIntake(admin, setup.intake.id);
    expect(await seen()).toBe("open");

    await suspendIntake(admin, setup.intake.id);
    expect(await seen()).toBeNull();
    await expectCode(apply(), "conflict");

    await transitionIntake(admin, setup.intake.id, "closed");
    expect(await seen()).toBe("closed");
    // The same whatever the dates: closing early is not explained.
    expect(await seen(beforeOpening)).toBe("closed");
    await expectCode(apply(), "conflict");

    await transitionIntake(admin, setup.intake.id, "published");
    expect(await seen()).toBe("open");
    await transitionIntake(admin, setup.intake.id, "cancelled");
    expect(await seen()).toBeNull();
    await expectCode(apply(), "conflict");
    expect(await applicationCount()).toBe(0);
  });

  it("moves from upcoming to open to closed by the date alone, in the intake's time zone", async () => {
    await publishIntake(admin, setup.intake.id);
    expect(
      await Promise.all([beforeOpening, opening, lastMoment, closing].map((d) => seen(d))),
    ).toEqual(["upcoming", "open", "open", "closed"]);
    // Submitting follows the same instants.
    await expectCode(apply(beforeOpening), "conflict");
    await apply(opening);
    await apply(lastMoment);
    await expectCode(apply(closing), "conflict");
    expect(await applicationCount()).toBe(2);

    // The same dates further west open and close later.
    await db
      .update(intakes)
      .set({ timeZone: "America/New_York" })
      .where(eq(intakes.id, setup.intake.id));
    expect(await seen(opening)).toBe("upcoming");
    expect(await seen(closing)).toBe("open");
  });

  it("is full by enrolled students, not applications, and opens again when a place is added", async () => {
    await publishIntake(admin, setup.intake.id);
    await updateIntakeSettings(admin, setup.intake.id, { capacity: 1 });
    await apply();
    await apply();
    expect(await seen()).toBe("open"); // two applications, nobody enrolled
    await enrolSomeone();
    expect(await seen()).toBe("full");
    expect(await active()).toBeNull();
    await expectCode(apply(), "conflict");
    const intake = await getPublicIntake(db, SLUG, { now: during, includeUnavailable: true });
    expect(JSON.stringify(intake)).not.toMatch(/capacity|taken|enrol|"id"|status|email|phone/i);
    // Once its dates end, a full intake is simply closed.
    expect(await seen(closing)).toBe("closed");
    await updateIntakeSettings(admin, setup.intake.id, { capacity: 2 });
    expect(await seen()).toBe("open");
    await apply();
  });

  it("stays open while one programme can take applications, listing only that one", async () => {
    const other = await createProgramme(admin, { name: "Another Programme", slug: "another" });
    await assignProgramme(admin, setup.intake.id, { programmeId: other.id });
    await publishIntake(admin, setup.intake.id);
    await updateOffering(admin, setup.offering.id, { capacity: 1 });
    await enrolSomeone();
    const intake = await getPublicIntake(db, SLUG, { now: during, includeUnavailable: true });
    expect(intake).toMatchObject({ availability: "open", programmes: [{ slug: "another" }] });
    expect(intake!.programmes).toHaveLength(1);
  });

  it("never calls an intake open when nothing in it can be applied for", async () => {
    await publishIntake(admin, setup.intake.id);
    await updateOffering(admin, setup.offering.id, { status: "closed" });
    expect(
      await getPublicIntake(db, SLUG, { now: during, includeUnavailable: true }),
    ).toMatchObject({
      availability: "closed",
      programmes: [],
    });
    expect(await seen(beforeOpening)).toBe("closed");
    await expectCode(apply(), "conflict");
    await updateOffering(admin, setup.offering.id, { status: "open" });
    expect(await seen()).toBe("open");
    await withdrawFee(admin, setup.registrationFee.id);
    expect(await seen()).toBe("closed");
    await expectCode(apply(), "conflict");
  });

  it("orders open, upcoming, full, then closed; the default view stays open only", async () => {
    await publishIntake(admin, setup.intake.id);
    await anotherIntake("later", "2027-03-01", "2027-03-31");
    await anotherIntake("sooner", "2027-02-01", "2027-04-30");
    await anotherIntake("ended-first", "2026-10-01", "2026-10-31");
    await anotherIntake("ended-last", "2026-11-01", "2026-11-30");
    const full = await anotherIntake("full", "2027-01-01", "2027-01-20");
    await enrolSomeone("full", full.offeringId);
    await updateIntakeSettings(admin, full.id, { capacity: 1 });
    const all = await listPublicIntakes(db, { now: during, includeUnavailable: true });
    expect(all.map((i) => [i.slug, i.availability])).toEqual([
      [SLUG, "open"],
      ["sooner", "upcoming"],
      ["later", "upcoming"],
      ["full", "full"],
      ["ended-last", "closed"],
      ["ended-first", "closed"],
    ]);

    const open = await listPublicIntakes(db, { now: during });
    expect(open.map((i) => i.slug)).toEqual([SLUG]);
    expect(open.every((i) => !("availability" in i))).toBe(true);
    const [programme] = await listPublicProgrammes(db, during);
    expect(programme.intakes.map((i) => i.slug)).toEqual([SLUG]);
    await expectCode(apply(during, "sooner"), "conflict");
    await expectCode(apply(during, "full"), "conflict");
    await expectCode(apply(during, "ended-last"), "conflict");
  });

  it("keeps existing payment rules: the closing date doesn't stop payment, closing by staff does", async () => {
    const fake = new FakePaystack();
    await publishIntake(admin, setup.intake.id);
    const rows = [];
    for (let i = 0; i < 2; i++) {
      const { reference } = await apply(lastMoment);
      rows.push(
        (await db.select().from(applications).where(eq(applications.reference, reference)))[0],
      );
    }
    const afterClosing = new Date(closing.getTime() + 60_000);
    expect(await seen(afterClosing)).toBe("closed");
    expect((await startCheckout(db, fake.client(), rows[0], afterClosing)).status).toBe("redirect");
    await transitionIntake(admin, setup.intake.id, "closed");
    expect(await seen(afterClosing)).toBe("closed");
    await expectCode(startCheckout(db, fake.client(), rows[1], afterClosing), "conflict");
  });
});
