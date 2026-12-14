/*
 * Invites the first Huzali administrator, with every permission. Everyone
 * after that is invited from the admin portal. Refuses to run once any
 * administrator exists or has been invited.
 *
 *   npm run admin:invite-first -- --email owner@example.com --name "Full Name" \
 *     --confirm-database <database name> [--production]
 *
 * Reads the backend .env. The invitation email links to ADMIN_URL/sign-up.
 * --confirm-database must repeat the database name in DATABASE_URL, and
 * production Clerk keys additionally need --production, so the script cannot
 * act on the wrong environment by accident.
 */
import { parseArgs } from "node:util";

import { clerkIdentityFor } from "@/auth/clerk-identity";
import { loadConfig } from "@/config/env";
import { createDatabase } from "@/database/client";
import { inviteFirstAdmin } from "@/modules/administrators/invitations";
import { isAppError } from "@/shared/errors";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    "confirm-database": { type: "string" },
    production: { type: "boolean", default: false },
  },
});
const config = loadConfig();
const databaseName = new URL(config.databaseUrl).pathname.slice(1);
const live = config.clerk?.secretKey.startsWith("sk_live_") ?? false;

if (!values.email || !values.name || !values["confirm-database"]) {
  console.error(
    'Usage: npm run admin:invite-first -- --email <email> --name "<full name>" --confirm-database <name> [--production]',
  );
  process.exit(1);
}
if (!config.clerk) {
  console.error("CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY must be set.");
  process.exit(1);
}
if (values["confirm-database"] !== databaseName) {
  console.error(
    `--confirm-database does not match the database in DATABASE_URL (${databaseName}).`,
  );
  process.exit(1);
}
if (live && !values.production) {
  console.error("These are production Clerk keys; add --production only if that is intended.");
  process.exit(1);
}

const database = createDatabase({ url: config.databaseUrl, maxConnections: 1 });
try {
  const invitation = await inviteFirstAdmin(
    database.db,
    { email: values.email, displayName: values.name },
    { identity: clerkIdentityFor(config.clerk.secretKey, config.adminUrl) },
  );
  console.log(
    `Invitation sent (${live ? "production" : "development"} Clerk, database ${databaseName}); valid until ${invitation.expiresAt.toISOString()}.`,
  );
} catch (error) {
  console.error(isAppError(error) ? error.message : error);
  process.exitCode = 1;
} finally {
  await database.close();
}
