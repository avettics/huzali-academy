import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { recordAudit } from "@/modules/audit/record";
import { intakes, locations } from "@/database/schema";
import type { Database } from "@/database/types";
import { conflict, notFound } from "@/shared/errors";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { name, optionalText, parseInput, slug, timeZone } from "@/shared/validation";

export const locationFields = {
  name,
  slug,
  area: optionalText,
  city: name,
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  address: optionalText,
  timeZone,
};
export const createSchema = z.strictObject({
  ...locationFields,
  countryCode: locationFields.countryCode.default("KE"),
});
export const updateSchema = z.strictObject(locationFields).partial();

async function lockLocation(tx: Database, locationId: string) {
  const [row] = await tx.select().from(locations).where(eq(locations.id, locationId)).for("update");
  if (!row) throw notFound("Location");
  return row;
}

export async function createLocation(ctx: AdminContext, input: unknown) {
  const values = parseInput(createSchema, input);
  return adminTransaction(ctx, "academy.locations.manage", async (tx, actor) => {
    const [row] = await tx.insert(locations).values(values).returning();
    await recordAudit(tx, actor, {
      action: "location.created",
      entityType: "location",
      entityId: row.id,
      data: values,
    });
    return row;
  });
}

export async function updateLocation(ctx: AdminContext, locationId: string, input: unknown) {
  const values = parseInput(updateSchema, input);
  return adminTransaction(ctx, "academy.locations.manage", async (tx, actor) => {
    const current = await lockLocation(tx, locationId);
    if (current.status === "archived") throw conflict("Archived locations cannot be edited.");
    const [row] = await tx
      .update(locations)
      .set(values)
      .where(eq(locations.id, locationId))
      .returning();
    await recordAudit(tx, actor, {
      action: "location.updated",
      entityType: "location",
      entityId: locationId,
      data: values,
    });
    return row;
  });
}

/* Archiving is blocked while a published or suspended intake uses the location. */
export async function archiveLocation(ctx: AdminContext, locationId: string) {
  return adminTransaction(ctx, "academy.locations.manage", async (tx, actor) => {
    const current = await lockLocation(tx, locationId);
    if (current.status === "archived") return current;
    const [live] = await tx
      .select({ id: intakes.id })
      .from(intakes)
      .where(
        and(
          eq(intakes.locationId, locationId),
          inArray(intakes.status, ["published", "suspended"]),
        ),
      )
      .limit(1);
    if (live) throw conflict("A published or suspended intake still uses this location.");
    const [row] = await tx
      .update(locations)
      .set({ status: "archived", archivedAt: new Date() })
      .where(eq(locations.id, locationId))
      .returning();
    await recordAudit(tx, actor, {
      action: "location.archived",
      entityType: "location",
      entityId: locationId,
    });
    return row;
  });
}

export async function listLocations(ctx: AdminContext) {
  return adminRead(ctx, "academy.locations.manage", (db) =>
    db.select().from(locations).orderBy(asc(locations.name)),
  );
}
