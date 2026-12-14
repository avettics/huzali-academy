import { and, asc, eq, inArray } from "drizzle-orm";

import {
  editions,
  feeDefinitions,
  intakeOfferings,
  intakes,
  locations,
  programmes,
} from "@/database/schema";
import type { Database } from "@/database/types";

import { enrollmentState } from "@/modules/academy/availability";
import { countPlacesTaken } from "@/modules/academy/enrollment-counts";

/*
 * What the public website may show: ACTIVE intakes only. An intake is active
 * at `now` when it is published, today (in its time zone) is within its
 * application dates, and at least one of its programmes is eligible:
 *   - the offering is open and its programme is active,
 *   - no intake or programme capacity is used up,
 *   - an active registration fee applies (applicants must pay one).
 * Only eligible programmes are listed. Draft, suspended, closed, cancelled,
 * not-yet-open, ended and full intakes are absent, from the list and from
 * the single-intake lookup alike. Payment-provider availability does not
 * affect this: an outage disables payment, not the intake.
 *
 * Built field by field, so nothing new reaches public pages unless added
 * here on purpose. Place counts and capacities stay private.
 */
export type PublicFee = { amountMinor: number; currency: string };

export type PublicIntake = {
  slug: string;
  name: string;
  edition: string;
  location: { name: string; area: string | null; city: string };
  timeZone: string;
  applications: { opensOn: string; closesOn: string };
  programmes: Array<{
    slug: string;
    name: string;
    summary: string | null;
    registrationFee: PublicFee;
    tuitionFee: PublicFee | null;
  }>;
};

async function loadActiveIntakes(db: Database, now: Date, slug?: string): Promise<PublicIntake[]> {
  const rows = await db
    .select({ intake: intakes, edition: editions.name, location: locations })
    .from(intakes)
    .innerJoin(editions, eq(editions.id, intakes.editionId))
    .innerJoin(locations, eq(locations.id, intakes.locationId))
    .where(and(eq(intakes.status, "published"), slug ? eq(intakes.slug, slug) : undefined))
    .orderBy(asc(intakes.enrollmentClosesOn), asc(intakes.name));
  const candidates = rows.filter(
    ({ intake }) =>
      enrollmentState(
        {
          status: intake.status,
          timeZone: intake.timeZone,
          opensOn: intake.enrollmentOpensOn,
          closesOn: intake.enrollmentClosesOn,
          limits: [],
        },
        now,
      ) === "open",
  );
  if (candidates.length === 0) return [];

  const intakeIds = candidates.map((r) => r.intake.id);
  const offerings = await db
    .select({ offering: intakeOfferings, programme: programmes })
    .from(intakeOfferings)
    .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
    .where(
      and(
        inArray(intakeOfferings.intakeId, intakeIds),
        eq(intakeOfferings.status, "open"),
        eq(programmes.status, "active"),
      ),
    )
    .orderBy(asc(programmes.name));
  const fees = await db
    .select()
    .from(feeDefinitions)
    .where(and(inArray(feeDefinitions.intakeId, intakeIds), eq(feeDefinitions.status, "active")));
  // Places are counted across every offering of an intake, open or not.
  const allOfferings = await db
    .select({ id: intakeOfferings.id, intakeId: intakeOfferings.intakeId })
    .from(intakeOfferings)
    .where(inArray(intakeOfferings.intakeId, intakeIds));
  const taken = await countPlacesTaken(
    db,
    allOfferings.map((o) => o.id),
  );

  const feeFor = (intakeId: string, offeringId: string, kind: "registration" | "tuition") => {
    const fee =
      fees.find((f) => f.intakeId === intakeId && f.offeringId === offeringId && f.kind === kind) ??
      fees.find((f) => f.intakeId === intakeId && f.offeringId === null && f.kind === kind);
    return fee ? { amountMinor: fee.amountMinor, currency: fee.currency } : null;
  };

  const result: PublicIntake[] = [];
  for (const { intake, edition, location } of candidates) {
    const intakeTaken = allOfferings
      .filter((o) => o.intakeId === intake.id)
      .reduce((sum, o) => sum + (taken.get(o.id) ?? 0), 0);
    const eligible = offerings
      .filter(({ offering }) => offering.intakeId === intake.id)
      .flatMap(({ offering, programme }) => {
        const state = enrollmentState(
          {
            status: intake.status,
            timeZone: intake.timeZone,
            opensOn: intake.enrollmentOpensOn,
            closesOn: intake.enrollmentClosesOn,
            limits: [
              { capacity: intake.capacity, enrolled: intakeTaken },
              { capacity: offering.capacity, enrolled: taken.get(offering.id) ?? 0 },
            ],
          },
          now,
        );
        const registrationFee = feeFor(intake.id, offering.id, "registration");
        if (state !== "open" || !registrationFee) return [];
        return [
          {
            slug: programme.slug,
            name: programme.name,
            summary: programme.summary,
            registrationFee,
            tuitionFee: feeFor(intake.id, offering.id, "tuition"),
          },
        ];
      });
    if (eligible.length === 0) continue;
    result.push({
      slug: intake.slug,
      name: intake.name,
      edition,
      location: { name: location.name, area: location.area, city: location.city },
      timeZone: intake.timeZone,
      // Both dates are set: the intake would not be open otherwise.
      applications: { opensOn: intake.enrollmentOpensOn!, closesOn: intake.enrollmentClosesOn! },
      programmes: eligible,
    });
  }
  return result;
}

/* Intakes taking applications at `now`, soonest closing first. */
export function listPublicIntakes(db: Database, now = new Date()) {
  return loadActiveIntakes(db, now);
}

/* One active intake, or null: unknown and inactive intakes are indistinguishable. */
export async function getPublicIntake(db: Database, slug: string, now = new Date()) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return null;
  const [intake] = await loadActiveIntakes(db, now, slug);
  return intake ?? null;
}

/*
 * Programmes taking applications in at least one active intake, each with
 * those intakes. Derived from the active intake data only.
 */
export async function listPublicProgrammes(db: Database, now = new Date()) {
  const bySlug = new Map<
    string,
    {
      slug: string;
      name: string;
      summary: string | null;
      intakes: { slug: string; name: string }[];
    }
  >();
  for (const intake of await loadActiveIntakes(db, now)) {
    for (const programme of intake.programmes) {
      const entry = bySlug.get(programme.slug) ?? {
        slug: programme.slug,
        name: programme.name,
        summary: programme.summary,
        intakes: [],
      };
      entry.intakes.push({ slug: intake.slug, name: intake.name });
      bySlug.set(programme.slug, entry);
    }
  }
  return [...bySlug.values()].sort((a, b) => a.name.localeCompare(b.name));
}
