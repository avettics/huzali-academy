import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { z } from "zod";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { adminUsers, auditEvents, enquiries } from "@/database/schema";
import { recordAudit } from "@/modules/audit/record";
import { invalidTransition, notFound } from "@/shared/errors";
import { containsPattern, id, optionalText, parseInput } from "@/shared/validation";

/* Staff follow-up of website enquiries. Opening one is audited (personal data). */

type EnquiryStatus = (typeof enquiries.$inferSelect)["status"];

export const ENQUIRY_TRANSITIONS: Record<EnquiryStatus, readonly EnquiryStatus[]> = {
  new: ["in_progress", "closed"],
  in_progress: ["closed"],
  closed: ["in_progress"],
};

export const enquiryListSchema = z.strictObject({
  kind: z.enum(enquiries.kind.enumValues).optional(),
  status: z.array(z.enum(enquiries.status.enumValues)).optional(),
  /* Name, email or organisation; part of any is enough. */
  search: z.string().trim().max(100).optional(),
  limit: z.int().min(1).max(200).default(100),
  offset: z.int().min(0).default(0),
});

/* Newest first; only what a list needs (no message, phone or email). */
export async function listEnquiries(ctx: AdminContext, input: unknown = {}) {
  const filter = parseInput(enquiryListSchema, input);
  const term = filter.search ? containsPattern(filter.search) : null;
  return adminRead(ctx, "platform.enquiries.manage", (db) =>
    db
      .select({
        id: enquiries.id,
        kind: enquiries.kind,
        status: enquiries.status,
        fullName: enquiries.fullName,
        organisation: enquiries.organisation,
        organisationType: enquiries.organisationType,
        submittedAt: enquiries.submittedAt,
      })
      .from(enquiries)
      .where(
        and(
          filter.kind ? eq(enquiries.kind, filter.kind) : undefined,
          filter.status?.length ? inArray(enquiries.status, filter.status) : undefined,
          term
            ? or(
                ilike(enquiries.fullName, term),
                ilike(enquiries.email, term),
                ilike(enquiries.organisation, term),
              )
            : undefined,
        ),
      )
      .orderBy(desc(enquiries.submittedAt), desc(enquiries.id))
      .limit(filter.limit)
      .offset(filter.offset),
  );
}

export async function getEnquiry(ctx: AdminContext, enquiryId: unknown) {
  return adminTransaction(ctx, "platform.enquiries.manage", async (tx, actor) => {
    const key = parseInput(id, enquiryId);
    const [row] = await tx
      .select({
        enquiry: enquiries,
        handledBy: adminUsers.displayName,
      })
      .from(enquiries)
      .leftJoin(adminUsers, eq(adminUsers.id, enquiries.handledByAdminId))
      .where(eq(enquiries.id, key));
    if (!row) throw notFound("Enquiry");
    await recordAudit(tx, actor, {
      action: "enquiry.viewed",
      entityType: "enquiry",
      entityId: key,
    });
    const notes = await tx
      .select({
        id: auditEvents.id,
        occurredAt: auditEvents.occurredAt,
        actorEmail: auditEvents.actorEmail,
        action: auditEvents.action,
        data: auditEvents.data,
      })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityType, "enquiry"),
          eq(auditEvents.entityId, key),
          eq(auditEvents.action, "enquiry.status_changed"),
        ),
      )
      .orderBy(desc(auditEvents.occurredAt))
      .limit(50);
    const { submissionKey: _key, ...enquiry } = row.enquiry;
    void _key;
    return {
      enquiry: { ...enquiry, handledBy: row.handledBy },
      allowedStatuses: ENQUIRY_TRANSITIONS[enquiry.status],
      history: notes,
    };
  });
}

export const statusSchema = z.strictObject({
  enquiryId: id,
  status: z.enum(enquiries.status.enumValues),
  /* What was done; kept in the audit log. */
  note: optionalText,
});

export async function setEnquiryStatus(ctx: AdminContext, input: unknown) {
  const values = parseInput(statusSchema, input);
  return adminTransaction(ctx, "platform.enquiries.manage", async (tx, actor) => {
    const [current] = await tx
      .select()
      .from(enquiries)
      .where(eq(enquiries.id, values.enquiryId))
      .for("update");
    if (!current) throw notFound("Enquiry");
    if (!ENQUIRY_TRANSITIONS[current.status].includes(values.status)) {
      throw invalidTransition("Enquiry", current.status, values.status);
    }
    const [row] = await tx
      .update(enquiries)
      .set({
        status: values.status,
        statusChangedAt: new Date(),
        handledByAdminId: actor.adminUserId,
      })
      .where(eq(enquiries.id, current.id))
      .returning({ id: enquiries.id, status: enquiries.status });
    await recordAudit(tx, actor, {
      action: "enquiry.status_changed",
      entityType: "enquiry",
      entityId: current.id,
      data: { from: current.status, to: values.status, note: values.note },
    });
    return row;
  });
}
