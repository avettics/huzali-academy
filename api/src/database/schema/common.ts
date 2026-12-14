import { customType, timestamp } from "drizzle-orm/pg-core";

/* created_at / updated_at for every mutable table, always time-zone aware. */
export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const SLUG_PATTERN = "^[a-z0-9]+(-[a-z0-9]+)*$";

/* Raw bytes (bytea), e.g. a SHA-256 hash. */
export const bytes = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType: () => "bytea",
  fromDriver: (value) => Buffer.from(value),
});
