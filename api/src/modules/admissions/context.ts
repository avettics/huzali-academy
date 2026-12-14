import type { Database } from "@/database/types";
import type { PaystackClient } from "@/modules/payments/paystack";

/*
 * What public (unauthenticated) services receive: the database and an
 * identifier for the client, used only for rate limiting. Callers build it
 * from getDb() and clientIdFromHeaders(await headers()).
 */
export type PublicContext = {
  db: Database;
  clientId: string;
  now?: Date;
  /* Null or absent: online payment is not configured. */
  paystack?: PaystackClient | null;
};
