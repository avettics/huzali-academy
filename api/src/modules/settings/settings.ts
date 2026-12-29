import { eq } from "drizzle-orm";

import { adminRead, adminTransaction, type AdminContext } from "@/auth/admin-context";
import { recordAudit } from "@/modules/audit/record";
import { operationalSettings } from "@/database/schema";
import type { Database } from "@/database/types";
import { validationFailed } from "@/shared/errors";

import {
  isSettingKey,
  SETTINGS,
  type SettingKey,
  type SettingValue,
} from "@/modules/settings/catalogue";

/*
 * A stored value that no longer fits the catalogue (after a code change) is
 * ignored in favour of the default, so a bad row can never switch on
 * behaviour nobody configured.
 */
function valueOf<K extends SettingKey>(key: K, row: { value: unknown } | undefined) {
  const definition = SETTINGS[key];
  if (row) {
    const parsed = definition.schema.safeParse(row.value);
    if (parsed.success) return parsed.data as SettingValue<K>;
  }
  return structuredClone(definition.default) as SettingValue<K>;
}

/* The current value of a setting. */
export async function getSetting<K extends SettingKey>(
  db: Database,
  key: K,
): Promise<SettingValue<K>> {
  const [row] = await db
    .select({ value: operationalSettings.value })
    .from(operationalSettings)
    .where(eq(operationalSettings.key, key));
  return valueOf(key, row);
}

export async function listSettings(ctx: AdminContext) {
  return adminRead(ctx, "platform.settings.manage", async (db) => {
    const rows = await db
      .select({ key: operationalSettings.key, value: operationalSettings.value })
      .from(operationalSettings);
    const stored = new Map(rows.map((row) => [row.key, row]));
    return (Object.keys(SETTINGS) as SettingKey[]).map((key) => ({
      key,
      value: valueOf(key, stored.get(key)) as unknown,
      default: SETTINGS[key].default as unknown,
    }));
  });
}

export async function updateSetting(ctx: AdminContext, key: string, value: unknown) {
  if (!isSettingKey(key)) throw validationFailed("Unknown setting.", { key });
  const parsed = SETTINGS[key].schema.safeParse(value);
  if (!parsed.success) {
    throw validationFailed("This value is not allowed for the setting.", {
      key,
      issues: parsed.error.issues.map((issue) => issue.message),
    });
  }
  return adminTransaction(ctx, "platform.settings.manage", async (tx, actor) => {
    const previous = await getSetting(tx, key);
    await tx
      .insert(operationalSettings)
      .values({
        key,
        value: parsed.data,
        updatedByAdminId: actor.adminUserId,
      })
      .onConflictDoUpdate({
        target: operationalSettings.key,
        set: {
          value: parsed.data,
          updatedAt: new Date(),
          updatedByAdminId: actor.adminUserId,
        },
      });
    await recordAudit(tx, actor, {
      action: "setting.updated",
      entityType: "setting",
      entityId: null,
      data: { key, from: previous, to: parsed.data },
    });
    return parsed.data;
  });
}
