import { sql } from "drizzle-orm";
import { check, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { adminUsers } from "@/database/schema/admin";

/*
 * Operational settings changed from the admin dashboard. Keys and value
 * shapes are defined (and validated) by the settings catalogue in code; a
 * key with no row uses the catalogue's default.
 */
export const operationalSettings = pgTable("operational_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedByAdminId: uuid("updated_by_admin_id").references(() => adminUsers.id, {
    onDelete: "restrict",
  }),
});

/*
 * Fixed-window counters for rate limiting public actions. The key is a
 * keyed hash of the scope and client identifier, never the raw IP address.
 */
export const rateLimitBuckets = pgTable(
  "rate_limit_buckets",
  {
    key: text("key").primaryKey(),
    windowStartedAt: timestamp("window_started_at", {
      withTimezone: true,
    }).notNull(),
    count: integer("count").notNull(),
  },
  (t) => [check("rate_limit_buckets_count_positive", sql`${t.count} > 0`)],
);
