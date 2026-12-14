import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { recordAudit } from "@/modules/audit/record";
import { editions } from "@/database/schema";
import { conflict, invalidTransition, notFound } from "@/shared/errors";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { name, parseInput, slug } from "@/shared/validation";

type EditionStatus = (typeof editions.$inferSelect)["status"];

export const editionSchema = z.strictObject({
  name,
  slug,
  sequence: z.int().min(1).max(1000),
});

const EDITION_TRANSITIONS: Record<EditionStatus, readonly EditionStatus[]> = {
  planned: ["active", "archived"],
  active: ["completed"],
  completed: ["archived"],
  archived: [],
};

export async function createEdition(ctx: AdminContext, input: unknown) {
  const values = parseInput(editionSchema, input);
  return adminTransaction(ctx, "academy.editions.manage", async (tx, actor) => {
    const [row] = await tx.insert(editions).values(values).returning();
    await recordAudit(tx, actor, {
      action: "edition.created",
      entityType: "edition",
      entityId: row.id,
      data: values,
    });
    return row;
  });
}

export async function updateEdition(ctx: AdminContext, editionId: string, input: unknown) {
  const values = parseInput(editionSchema.partial(), input);
  return adminTransaction(ctx, "academy.editions.manage", async (tx, actor) => {
    const [current] = await tx
      .select()
      .from(editions)
      .where(eq(editions.id, editionId))
      .for("update");
    if (!current) throw notFound("Edition");
    if (current.status === "archived") throw conflict("Archived editions cannot be edited.");
    const [row] = await tx
      .update(editions)
      .set(values)
      .where(eq(editions.id, editionId))
      .returning();
    await recordAudit(tx, actor, {
      action: "edition.updated",
      entityType: "edition",
      entityId: editionId,
      data: values,
    });
    return row;
  });
}

export async function setEditionStatus(ctx: AdminContext, editionId: string, input: unknown) {
  const to = parseInput(z.enum(["planned", "active", "completed", "archived"]), input);
  return adminTransaction(ctx, "academy.editions.manage", async (tx, actor) => {
    const [current] = await tx
      .select()
      .from(editions)
      .where(eq(editions.id, editionId))
      .for("update");
    if (!current) throw notFound("Edition");
    if (!EDITION_TRANSITIONS[current.status].includes(to))
      throw invalidTransition("Edition", current.status, to);
    const [row] = await tx
      .update(editions)
      .set({ status: to })
      .where(eq(editions.id, editionId))
      .returning();
    await recordAudit(tx, actor, {
      action: "edition.status_changed",
      entityType: "edition",
      entityId: editionId,
      data: { from: current.status, to },
    });
    return row;
  });
}

export async function listEditions(ctx: AdminContext) {
  return adminRead(ctx, "academy.editions.manage", (db) =>
    db.select().from(editions).orderBy(desc(editions.sequence)),
  );
}
