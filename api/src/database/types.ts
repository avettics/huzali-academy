import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import type * as schema from "@/database/schema";

/* A database handle or an open transaction; services accept either. */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
