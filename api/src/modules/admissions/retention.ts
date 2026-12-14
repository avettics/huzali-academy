import { and, inArray, isNull, lt, sql } from "drizzle-orm";

import { recordAudit } from "@/modules/audit/record";
import { applications } from "@/database/schema";
import type { Database } from "@/database/types";
import { getSetting } from "@/modules/settings/settings";
import { revokeAccessTokens } from "@/modules/admissions/access-tokens";

/*
 * Redacts the personal details of rejected, withdrawn and lapsed applications once
 * they have been closed for the configured number of months. The reference,
 * status, dates and financial records stay, so totals and the audit trail
 * remain whole. Does nothing until an administrator sets a retention period.
 * Meant to run on a schedule (a cron route or job), as the system.
 */
export async function redactClosedApplications(db: Database, now = new Date()) {
  const months = await getSetting(db, "dataRetention.closedApplicationMonths");
  if (months === null) return { redacted: 0 };
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);

  return db.transaction(async (tx) => {
    const rows = await tx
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
      .where(
        and(
          inArray(applications.status, ["rejected", "withdrawn", "lapsed"]),
          isNull(applications.redactedAt),
          lt(sql`coalesce(${applications.statusChangedAt}, ${applications.submittedAt})`, cutoff),
        ),
      )
      .returning({ id: applications.id });
    for (const row of rows) {
      await revokeAccessTokens(tx, row.id, now);
      await recordAudit(tx, "system", {
        action: "application.redacted",
        entityType: "application",
        entityId: row.id,
        data: { retentionMonths: months },
      });
    }
    return { redacted: rows.length };
  });
}
