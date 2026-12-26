import { createHmac } from "node:crypto";

import { lt, sql } from "drizzle-orm";

import { rateLimitBuckets } from "@/database/schema";
import type { Database } from "@/database/types";
import { AppError } from "@/shared/errors";
import { getSetting } from "@/modules/settings/settings";

export type RateLimitScope =
  | "applicationSubmissions"
  | "paymentSubmissions"
  | "applicationLookups"
  | "enquirySubmissions"
  | "supportSubmissions"
  | "supportLookups";

function secret() {
  const value = process.env.RATE_LIMIT_SECRET;
  if (!value || value.length < 16) {
    throw new Error("RATE_LIMIT_SECRET is not set (16+ characters).");
  }
  return value;
}

/*
 * Counts one attempt by a client against a configurable fixed-window limit,
 * and refuses it once the limit is passed. The upsert is a single atomic
 * statement, so concurrent attempts cannot slip past the limit. Clients are
 * stored only as a keyed hash.
 */
export async function consumeRateLimit(
  db: Database,
  scope: RateLimitScope,
  clientId: string,
  now = new Date(),
) {
  const { limit, windowMinutes } = await getSetting(db, `rateLimits.${scope}`);
  const key = createHmac("sha256", secret()).update(`${scope}\u0000${clientId}`).digest("hex");
  const windowStart = new Date(now.getTime() - windowMinutes * 60_000);
  const nowIso = now.toISOString();
  const expired = sql`${rateLimitBuckets.windowStartedAt} <= ${windowStart.toISOString()}::timestamptz`;
  const [bucket] = await db
    .insert(rateLimitBuckets)
    .values({ key, windowStartedAt: now, count: 1 })
    .onConflictDoUpdate({
      target: rateLimitBuckets.key,
      set: {
        count: sql`CASE WHEN ${expired} THEN 1 ELSE ${rateLimitBuckets.count} + 1 END`,
        windowStartedAt: sql`CASE WHEN ${expired} THEN ${nowIso}::timestamptz ELSE ${rateLimitBuckets.windowStartedAt} END`,
      },
    })
    .returning();
  if (bucket.count > limit) {
    const retryAt = bucket.windowStartedAt.getTime() + windowMinutes * 60_000;
    throw new AppError("rate_limited", "Too many attempts. Please wait and try again.", {
      retryAfterSeconds: Math.max(1, Math.ceil((retryAt - now.getTime()) / 1000)),
    });
  }
}

/* Deletes counters older than a day (longer than any allowed window). */
export async function pruneRateLimitBuckets(db: Database, now = new Date()) {
  await db
    .delete(rateLimitBuckets)
    .where(lt(rateLimitBuckets.windowStartedAt, new Date(now.getTime() - 86_400_000)));
}

/*
 * The client address for rate limiting, from request headers. On Vercel the
 * platform sets x-forwarded-for (first entry is the client); elsewhere,
 * configure the proxy in front to do the same.
 */
export function clientIdFromHeaders(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}
