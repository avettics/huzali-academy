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

import { enrollmentState, type EnrollmentState } from "@/modules/academy/availability";
import { countPlacesTaken } from "@/modules/academy/enrollment-counts";

/*
 * What the public website may show. Two views, from one set of rules:
 *
 * - By default, ACTIVE intakes only. An intake is active at `now` when it is
 *   published, today (in its time zone) is within its application dates, and
 *   at least one of its programmes is eligible:
 *     - the offering is open and its programme is active,
 *     - no intake or programme capacity is used up,
 *     - an active registration fee applies (applicants must pay one).
 *   Only eligible programmes are listed.
 *
 * - With `includeUnavailable`, also published intakes that are not open yet,
 *   full or past their closing date, and intakes staff closed. Each says
 *   which in `availability`; nothing says why an intake closed. Listed only
 *   for information: submitApplication checks eligibility itself.
 *
 * Draft, suspended and cancelled intakes are absent from both, from the list
 * and from the single-intake lookup alike. Payment-provider availability
 * does not affect this: an outage disables payment, not the intake.
 *
 * Built field by field, so nothing new reaches public pages unless added
 * here on purpose. Place counts and capacities stay private.
 */
export const PUBLIC_AVAILABILITY = ["open", "upcoming", "full", "closed"] as const;
export type PublicAvailability = (typeof PUBLIC_AVAILABILITY)[number];

export type PublicFee = { amountMinor: number; currency: string };

export type PublicIntake = {
  slug: string;
  name: string;
  edition: string;
  location: { name: string; area: string | null; city: string };
  timeZone: string;
  /* Present only when unavailable intakes were asked for. */
  availability?: PublicAvailability;
  applications: { opensOn: string; closesOn: string };
  programmes: Array<{
    slug: string;
    name: string;
    summary: string | null;
    registrationFee: PublicFee;
    tuitionFee: PublicFee | null;
  }>;
};

type Options = { now?: Date; includeUnavailable?: boolean };

const AVAILABILITY: Partial<Record<EnrollmentState, PublicAvailability>> = {
  open: "open",
  not_yet_open: "upcoming",
  full: "full",
  closed: "closed",
};

async function loadIntakes(
  db: Database,
  { now = new Date(), includeUnavailable = false }: Options,
  slug?: string,
): Promise<PublicIntake[]> {
  const rows = await db
    .select({ intake: intakes, edition: editions.name, location: locations })
    .from(intakes)
    .innerJoin(editions, eq(editions.id, intakes.editionId))
    .innerJoin(locations, eq(locations.id, intakes.locationId))
    .where(
      and(
        inArray(intakes.status, includeUnavailable ? ["published", "closed"] : ["published"]),
        slug ? eq(intakes.slug, slug) : undefined,
      ),
    )
    .orderBy(asc(intakes.enrollmentClosesOn), asc(intakes.name));
  const candidates = rows.filter(({ intake }) => {
    // Always set once published (the settings and publish checks require them).
    if (!intake.enrollmentOpensOn || !intake.enrollmentClosesOn) return false;
    if (includeUnavailable) return true;
    const window = {
      status: intake.status,
      timeZone: intake.timeZone,
      opensOn: intake.enrollmentOpensOn,
      closesOn: intake.enrollmentClosesOn,
      limits: [],
    };
    return enrollmentState(window, now) === "open";
  });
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
    const programmesByState = new Map<PublicAvailability, PublicIntake["programmes"]>();
    for (const { offering, programme } of offerings) {
      if (offering.intakeId !== intake.id) continue;
      const registrationFee = feeFor(intake.id, offering.id, "registration");
      if (!registrationFee) continue;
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
      const availability = AVAILABILITY[state];
      if (!availability) continue;
      const listed = programmesByState.get(availability) ?? [];
      listed.push({
        slug: programme.slug,
        name: programme.name,
        summary: programme.summary,
        registrationFee,
        tuitionFee: feeFor(intake.id, offering.id, "tuition"),
      });
      programmesByState.set(availability, listed);
    }
    // One programme taking applications makes the intake open. With none that
    // could (every programme closed or withdrawn), nothing can be applied for.
    const availability = PUBLIC_AVAILABILITY.find((a) => programmesByState.has(a)) ?? "closed";
    if (availability !== "open" && !includeUnavailable) continue;
    result.push({
      slug: intake.slug,
      name: intake.name,
      edition,
      location: { name: location.name, area: location.area, city: location.city },
      timeZone: intake.timeZone,
      ...(includeUnavailable && { availability }),
      // Both dates are set: candidates without them were left out.
      applications: { opensOn: intake.enrollmentOpensOn!, closesOn: intake.enrollmentClosesOn! },
      programmes: programmesByState.get(availability) ?? [],
    });
  }
  return includeUnavailable ? result.sort(byAvailability) : result;
}

/*
 * Open first (soonest closing), then upcoming (soonest opening), full, and
 * closed (latest first).
 */
function byAvailability(a: PublicIntake, b: PublicIntake) {
  const rank = (i: PublicIntake) => PUBLIC_AVAILABILITY.indexOf(i.availability!);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  const [x, y] = [a.applications, b.applications];
  if (a.availability === "upcoming") return x.opensOn.localeCompare(y.opensOn);
  if (a.availability === "closed") return y.closesOn.localeCompare(x.closesOn);
  return x.closesOn.localeCompare(y.closesOn);
}

/* Intakes taking applications, soonest closing first; or all that may be shown. */
export function listPublicIntakes(db: Database, options: Options = {}) {
  return loadIntakes(db, options);
}

/* One such intake, or null: unknown and hidden intakes are indistinguishable. */
export async function getPublicIntake(db: Database, slug: string, options: Options = {}) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return null;
  const [intake] = await loadIntakes(db, options, slug);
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
  for (const intake of await loadIntakes(db, { now })) {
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
