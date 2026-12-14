import { and, asc, eq, inArray, max } from "drizzle-orm";
import { z } from "zod";

import { recordAudit } from "@/modules/audit/record";
import { curriculumModules, intakeOfferings, intakes, programmes } from "@/database/schema";
import type { Database } from "@/database/types";
import { conflict, notFound, validationFailed } from "@/shared/errors";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { id, longText, name, optionalText, parseInput, slug } from "@/shared/validation";

export const programmeSchema = z.strictObject({ name, slug, summary: optionalText });
export const moduleSchema = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: longText.nullish().transform((v) => v || null),
});

async function lockProgramme(tx: Database, programmeId: string) {
  const [row] = await tx
    .select()
    .from(programmes)
    .where(eq(programmes.id, programmeId))
    .for("update");
  if (!row) throw notFound("Programme");
  return row;
}

async function lockActiveProgramme(tx: Database, programmeId: string) {
  const row = await lockProgramme(tx, programmeId);
  if (row.status === "archived") throw conflict("Archived programmes cannot be edited.");
  return row;
}

export async function createProgramme(ctx: AdminContext, input: unknown) {
  const values = parseInput(programmeSchema, input);
  return adminTransaction(ctx, "academy.programmes.manage", async (tx, actor) => {
    const [row] = await tx.insert(programmes).values(values).returning();
    await recordAudit(tx, actor, {
      action: "programme.created",
      entityType: "programme",
      entityId: row.id,
      data: values,
    });
    return row;
  });
}

export async function updateProgramme(ctx: AdminContext, programmeId: string, input: unknown) {
  const values = parseInput(programmeSchema.partial(), input);
  return adminTransaction(ctx, "academy.programmes.manage", async (tx, actor) => {
    await lockActiveProgramme(tx, programmeId);
    const [row] = await tx
      .update(programmes)
      .set(values)
      .where(eq(programmes.id, programmeId))
      .returning();
    await recordAudit(tx, actor, {
      action: "programme.updated",
      entityType: "programme",
      entityId: programmeId,
      data: values,
    });
    return row;
  });
}

/* Archiving is blocked while the programme is open in a published or suspended intake. */
export async function archiveProgramme(ctx: AdminContext, programmeId: string) {
  return adminTransaction(ctx, "academy.programmes.manage", async (tx, actor) => {
    const current = await lockProgramme(tx, programmeId);
    if (current.status === "archived") return current;
    const [live] = await tx
      .select({ id: intakeOfferings.id })
      .from(intakeOfferings)
      .innerJoin(intakes, eq(intakes.id, intakeOfferings.intakeId))
      .where(
        and(
          eq(intakeOfferings.programmeId, programmeId),
          eq(intakeOfferings.status, "open"),
          inArray(intakes.status, ["published", "suspended"]),
        ),
      )
      .limit(1);
    if (live) throw conflict("This programme is still open in a published or suspended intake.");
    const [row] = await tx
      .update(programmes)
      .set({ status: "archived", archivedAt: new Date() })
      .where(eq(programmes.id, programmeId))
      .returning();
    await recordAudit(tx, actor, {
      action: "programme.archived",
      entityType: "programme",
      entityId: programmeId,
    });
    return row;
  });
}

export async function addCurriculumModule(ctx: AdminContext, programmeId: string, input: unknown) {
  const values = parseInput(moduleSchema, input);
  return adminTransaction(ctx, "academy.programmes.manage", async (tx, actor) => {
    await lockActiveProgramme(tx, programmeId);
    const [{ last }] = await tx
      .select({ last: max(curriculumModules.position) })
      .from(curriculumModules)
      .where(eq(curriculumModules.programmeId, programmeId));
    const [row] = await tx
      .insert(curriculumModules)
      .values({ ...values, programmeId, position: (last ?? -1) + 1 })
      .returning();
    await recordAudit(tx, actor, {
      action: "curriculum_module.added",
      entityType: "programme",
      entityId: programmeId,
      data: { moduleId: row.id, title: row.title },
    });
    return row;
  });
}

async function lockModule(tx: Database, moduleId: string) {
  const [row] = await tx
    .select()
    .from(curriculumModules)
    .where(eq(curriculumModules.id, moduleId))
    .for("update");
  if (!row) throw notFound("Curriculum module");
  await lockActiveProgramme(tx, row.programmeId);
  return row;
}

export async function updateCurriculumModule(ctx: AdminContext, moduleId: string, input: unknown) {
  const values = parseInput(moduleSchema.partial(), input);
  return adminTransaction(ctx, "academy.programmes.manage", async (tx, actor) => {
    const current = await lockModule(tx, moduleId);
    const [row] = await tx
      .update(curriculumModules)
      .set(values)
      .where(eq(curriculumModules.id, moduleId))
      .returning();
    await recordAudit(tx, actor, {
      action: "curriculum_module.updated",
      entityType: "programme",
      entityId: current.programmeId,
      data: { moduleId, ...values },
    });
    return row;
  });
}

export async function removeCurriculumModule(ctx: AdminContext, moduleId: string) {
  return adminTransaction(ctx, "academy.programmes.manage", async (tx, actor) => {
    const current = await lockModule(tx, moduleId);
    await tx.delete(curriculumModules).where(eq(curriculumModules.id, moduleId));
    await recordAudit(tx, actor, {
      action: "curriculum_module.removed",
      entityType: "programme",
      entityId: current.programmeId,
      data: { moduleId, title: current.title },
    });
  });
}

/* Sets the module order. `moduleIds` must list every module of the programme once. */
export async function reorderCurriculumModules(
  ctx: AdminContext,
  programmeId: string,
  input: unknown,
) {
  const moduleIds = parseInput(z.array(id).max(500), input);
  return adminTransaction(ctx, "academy.programmes.manage", async (tx, actor) => {
    await lockActiveProgramme(tx, programmeId);
    const existing = await tx
      .select({ id: curriculumModules.id })
      .from(curriculumModules)
      .where(eq(curriculumModules.programmeId, programmeId))
      .for("update");
    const known = new Set(existing.map((m) => m.id));
    if (
      moduleIds.length !== known.size ||
      new Set(moduleIds).size !== moduleIds.length ||
      !moduleIds.every((m) => known.has(m))
    ) {
      throw validationFailed("List every module of this programme exactly once.");
    }
    for (const [position, moduleId] of moduleIds.entries()) {
      await tx
        .update(curriculumModules)
        .set({ position })
        .where(eq(curriculumModules.id, moduleId));
    }
    await recordAudit(tx, actor, {
      action: "curriculum_module.reordered",
      entityType: "programme",
      entityId: programmeId,
      data: { moduleIds },
    });
  });
}

export async function getProgramme(ctx: AdminContext, programmeId: string) {
  return adminRead(ctx, "academy.programmes.manage", async (db) => {
    const [programme] = await db.select().from(programmes).where(eq(programmes.id, programmeId));
    if (!programme) throw notFound("Programme");
    const modules = await db
      .select()
      .from(curriculumModules)
      .where(eq(curriculumModules.programmeId, programmeId))
      .orderBy(asc(curriculumModules.position));
    return { ...programme, modules };
  });
}

/* All programmes, active first then archived, by name. */
export async function listProgrammes(ctx: AdminContext) {
  return adminRead(ctx, "academy.programmes.manage", (db) =>
    db.select().from(programmes).orderBy(asc(programmes.archivedAt), asc(programmes.name)),
  );
}
