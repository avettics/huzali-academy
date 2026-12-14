/*
 * Grants a permission that was added to the catalogue after administrators
 * were set up, to every active administrator who manages administrators.
 * Each grant is audited as a system action; others still get it from the
 * admin portal (Administration → Administrators).
 *
 *   npm run admin:grant-permission -- --permission platform.enquiries.manage \
 *     --confirm-database <database name>
 *
 * --confirm-database must repeat the database name in DATABASE_URL, so the
 * script cannot act on the wrong database by accident.
 */
import { parseArgs } from "node:util";

import { loadConfig } from "@/config/env";
import { createDatabase } from "@/database/client";
import { grantToAdministratorManagers } from "@/modules/administrators/admins";
import { isAppError } from "@/shared/errors";

const { values } = parseArgs({
  options: {
    permission: { type: "string" },
    "confirm-database": { type: "string" },
  },
});
const config = loadConfig();
const databaseName = new URL(config.databaseUrl).pathname.slice(1);

if (!values.permission || !values["confirm-database"]) {
  console.error(
    "Usage: npm run admin:grant-permission -- --permission <name> --confirm-database <name>",
  );
  process.exit(1);
}
if (values["confirm-database"] !== databaseName) {
  console.error(
    `--confirm-database does not match the database in DATABASE_URL (${databaseName}).`,
  );
  process.exit(1);
}

const database = createDatabase({ url: config.databaseUrl, maxConnections: 1 });
try {
  const granted = await grantToAdministratorManagers(database.db, values.permission);
  console.log(
    `Granted ${values.permission} to ${granted.length} administrator(s) in ${databaseName}.`,
  );
} catch (error) {
  console.error(isAppError(error) ? error.message : error);
  process.exitCode = 1;
} finally {
  await database.close();
}
