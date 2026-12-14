import { defineConfig } from "drizzle-kit";

/*
 * Generates SQL migrations into ./drizzle. Migrating needs a database URL;
 * on Neon, migrate over the direct (unpooled) connection, since PgBouncer's
 * transaction pooling does not suit schema changes. Never point this at
 * production without a reviewed plan and a backup.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/database/schema/index.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "",
  },
  strict: true,
  verbose: true,
});
