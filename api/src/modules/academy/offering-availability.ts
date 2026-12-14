import { and, eq, isNull } from "drizzle-orm";

import { feeDefinitions, intakeOfferings, intakes, programmes } from "@/database/schema";
import type { Database } from "@/database/types";
import { notFound } from "@/shared/errors";

import { enrollmentState } from "@/modules/academy/availability";
import { countPlacesTaken } from "@/modules/academy/enrollment-counts";

/*
 * An offering with its intake and the places taken, read under row locks
 * taken in a fixed order (intake, then offering) so concurrent writers queue
 * rather than deadlock. "share" lets many applications proceed together
 * while blocking intake changes; "update" serialises enrolments, so a
 * capacity check and the insert that relies on it cannot interleave.
 */
export async function loadOffering(tx: Database, offeringId: string, lock: "share" | "update") {
  const [ref] = await tx
    .select({ intakeId: intakeOfferings.intakeId })
    .from(intakeOfferings)
    .where(eq(intakeOfferings.id, offeringId));
  if (!ref) throw notFound("Programme offering");
  const [intake] = await tx
    .select()
    .from(intakes)
    .where(eq(intakes.id, ref.intakeId))
    .for(lock === "share" ? "share" : "update");
  const [row] = await tx
    .select({ offering: intakeOfferings, programme: programmes })
    .from(intakeOfferings)
    .innerJoin(programmes, eq(programmes.id, intakeOfferings.programmeId))
    .where(eq(intakeOfferings.id, offeringId))
    .for(lock === "share" ? "share" : "update", { of: intakeOfferings });
  const siblings = await tx
    .select({ id: intakeOfferings.id })
    .from(intakeOfferings)
    .where(eq(intakeOfferings.intakeId, intake.id));
  const taken = await countPlacesTaken(
    tx,
    siblings.map((s) => s.id),
  );
  const intakeTaken = [...taken.values()].reduce((a, b) => a + b, 0);
  const offeringTaken = taken.get(offeringId) ?? 0;
  return {
    intake,
    offering: row.offering,
    programme: row.programme,
    intakeTaken,
    offeringTaken,
    /* Whether the public may apply now: the website's own rule. */
    stateAt: (now: Date) =>
      enrollmentState(
        {
          status: intake.status,
          timeZone: intake.timeZone,
          opensOn: intake.enrollmentOpensOn,
          closesOn: intake.enrollmentClosesOn,
          offeringOpen: row.offering.status === "open" && row.programme.status === "active",
          limits: [
            { capacity: intake.capacity, enrolled: intakeTaken },
            { capacity: row.offering.capacity, enrolled: offeringTaken },
          ],
        },
        now,
      ),
  };
}

/* The active fee of a kind for an offering: its own, else the intake-wide one. */
export async function activeFee(
  tx: Database,
  intakeId: string,
  offeringId: string,
  kind: "registration" | "tuition",
) {
  const own = await tx
    .select()
    .from(feeDefinitions)
    .where(
      and(
        eq(feeDefinitions.intakeId, intakeId),
        eq(feeDefinitions.offeringId, offeringId),
        eq(feeDefinitions.kind, kind),
        eq(feeDefinitions.status, "active"),
      ),
    );
  if (own[0]) return own[0];
  const [shared] = await tx
    .select()
    .from(feeDefinitions)
    .where(
      and(
        eq(feeDefinitions.intakeId, intakeId),
        isNull(feeDefinitions.offeringId),
        eq(feeDefinitions.kind, kind),
        eq(feeDefinitions.status, "active"),
      ),
    );
  return shared ?? null;
}
