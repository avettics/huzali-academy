import { and, desc, eq, gte, lt, lte } from "drizzle-orm";
import { z } from "zod";

import { adminRead, type AdminContext } from "@/auth/admin-context";
import { auditEvents } from "@/database/schema";
import { id, parseInput } from "@/shared/validation";

export const auditQuerySchema = z.strictObject({
  entityType: z.string().trim().min(1).max(64).optional(),
  entityId: id.optional(),
  action: z.string().trim().min(1).max(64).optional(),
  actorAdminId: id.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /* Keyset pagination: pass the previous page's nextCursor. */
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/*
 * Reads the audit log, newest first, for the admin portal. Requires
 * platform.audit.read. The log is append-only; there is no way to change it here.
 */
export async function listAuditEvents(ctx: AdminContext, input: unknown = {}) {
  const q = parseInput(auditQuerySchema, input);
  return adminRead(ctx, "platform.audit.read", async (db) => {
    const rows = await db
      .select()
      .from(auditEvents)
      .where(
        and(
          q.entityType ? eq(auditEvents.entityType, q.entityType) : undefined,
          q.entityId ? eq(auditEvents.entityId, q.entityId) : undefined,
          q.action ? eq(auditEvents.action, q.action) : undefined,
          q.actorAdminId ? eq(auditEvents.actorAdminId, q.actorAdminId) : undefined,
          q.from ? gte(auditEvents.occurredAt, q.from) : undefined,
          q.to ? lte(auditEvents.occurredAt, q.to) : undefined,
          q.cursor ? lt(auditEvents.id, q.cursor) : undefined,
        ),
      )
      .orderBy(desc(auditEvents.id))
      .limit(q.limit + 1);
    const page = rows.slice(0, q.limit);
    return {
      events: page,
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null,
    };
  });
}
