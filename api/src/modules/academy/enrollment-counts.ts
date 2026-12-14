import { and, inArray, sql } from "drizzle-orm";

import { enrollments } from "@/database/schema";
import type { Database } from "@/database/types";

/* Enrolments that hold a place: pending and active. */
export const PLACE_HOLDING_STATUSES = ["pending", "active"] as const;

/* Place-holding enrolments per offering. Offerings with none are absent. */
export async function countPlacesTaken(db: Database, offeringIds: readonly string[]) {
  const counts = new Map<string, number>();
  if (offeringIds.length === 0) return counts;
  const rows = await db
    .select({
      offeringId: enrollments.offeringId,
      taken: sql<number>`count(*)::int`,
    })
    .from(enrollments)
    .where(
      and(
        inArray(enrollments.offeringId, [...offeringIds]),
        inArray(enrollments.status, [...PLACE_HOLDING_STATUSES]),
      ),
    )
    .groupBy(enrollments.offeringId);
  for (const row of rows) counts.set(row.offeringId, row.taken);
  return counts;
}
