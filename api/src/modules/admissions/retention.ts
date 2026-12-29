import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";

import { recordAudit } from "@/modules/audit/record";
import { applications } from "@/database/schema";
import { eachRecord, throwFailure } from "@/modules/maintenance/each-record";
import type { Database } from "@/database/types";
import { getSetting } from "@/modules/settings/settings";
import { revokeAccessTokens } from "@/modules/admissions/access-tokens";

/*
 * Redacts the personal details of rejected, withdrawn and lapsed applications once
 * they have been closed for the configured number of months. The reference,
 * status, dates and financial records stay, so totals and the audit trail
 * remain whole. Does nothing until an administrator sets a retention period.
 * Runs in scheduled maintenance, as the system, one application per
 * transaction.
 */
export async function redactClosedApplications(
  db: Database,
  now = new Date(),
  onFailure = throwFailure,
) {
  const months = await getSetting(db, "dataRetention.closedApplicationMonths");
  if (months === null) return { redacted: 0 };
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);

  const due = and(
    inArray(applications.status, ["rejected", "withdrawn", "lapsed"]),
    isNull(applications.redactedAt),
    lt(sql`coalesce(${applications.statusChangedAt}, ${applications.submittedAt})`, cutoff),
  );
  const candidates = await db.select({ id: applications.id }).from(applications).where(due);
  let redacted = 0;
  await eachRecord(candidates, {
    id: (c) => c.id,
    work: ({ id }) =>
      db.transaction(async (tx) => {
        const [row] = await tx
          .update(applications)
          .set({
            fullName: null,
            givenName: null,
            familyName: null,
            email: null,
            phone: null,
            dateOfBirth: null,
            redactedAt: now,
          })
          .where(and(eq(applications.id, id), due))
          .returning({ id: applications.id });
        if (!row) return;
        await revokeAccessTokens(tx, id, now);
        await recordAudit(tx, "system", {
          action: "application.redacted",
          entityType: "application",
          entityId: id,
          data: { retentionMonths: months },
        });
        redacted++;
      }),
    onFailure,
  });
  return { redacted };
}
