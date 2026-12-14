import type { Actor } from "@/auth/actor";
import { auditEvents } from "@/database/schema";
import type { Database } from "@/database/types";

export type AuditEntry = {
  action: string;
  entityType: string;
  entityId: string | null;
  data?: Record<string, unknown>;
};

/*
 * Who caused a change: an administrator, a member of the public (an
 * applicant using a public form), or the system itself (a scheduled job).
 */
export type AuditActor = Actor | "public" | "system";

/*
 * Records a change in the same transaction as the change itself, so one never
 * exists without the other. Never put personal data or secrets in `data`.
 */
export async function recordAudit(tx: Database, actor: AuditActor, entry: AuditEntry) {
  const admin = typeof actor === "string" ? null : actor;
  await tx.insert(auditEvents).values({
    actorKind: admin ? "admin" : (actor as "public" | "system"),
    actorAdminId: admin?.adminUserId ?? null,
    actorEmail: admin?.email ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    data: entry.data ?? {},
  });
}
