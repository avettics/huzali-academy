import { createHash, randomBytes } from "node:crypto";

import { and, eq, gt, isNull } from "drizzle-orm";

import { applicationAccessTokens, applications } from "@/database/schema";
import type { Database } from "@/database/types";
import { AppError } from "@/shared/errors";

/*
 * Applicant access without accounts. A token is 256 random bits, given to
 * the applicant once (base64url, 43 characters) and stored only as its
 * SHA-256 hash, so a database leak exposes no usable tokens. Applicants
 * send it as `Authorization: Bearer <token>`, never in a URL path or query.
 * A reference number alone grants nothing.
 */

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/* Access lasts this long after applications for the intake close (or after issue, if later). */
export const ACCESS_DAYS_AFTER_CLOSE = 30;
const DAY_MS = 86_400_000;

const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest();

/* Issues a new token for an application. Returns the token itself; only its hash is stored. */
export async function issueAccessToken(
  tx: Database,
  applicationId: string,
  closesAt: Date | null,
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const from = closesAt && closesAt > now ? closesAt : now;
  const expiresAt = new Date(from.getTime() + ACCESS_DAYS_AFTER_CLOSE * DAY_MS);
  await tx.insert(applicationAccessTokens).values({
    applicationId,
    tokenHash: hashToken(token),
    issuedAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

/* The bearer token from an Authorization header, or null. */
export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "");
  return match ? match[1] : null;
}

/*
 * The application a token grants access to. An unknown, malformed, expired
 * or revoked token, or a redacted application, all fail the same way.
 */
export async function applicationForToken(db: Database, token: string | null, now = new Date()) {
  if (!token || !TOKEN_PATTERN.test(token)) throw accessDenied();
  const [row] = await db
    .select({ tokenId: applicationAccessTokens.id, application: applications })
    .from(applicationAccessTokens)
    .innerJoin(applications, eq(applications.id, applicationAccessTokens.applicationId))
    .where(
      and(
        eq(applicationAccessTokens.tokenHash, hashToken(token)),
        isNull(applicationAccessTokens.revokedAt),
        gt(applicationAccessTokens.expiresAt, now),
        isNull(applications.redactedAt),
      ),
    );
  if (!row) throw accessDenied();
  await db
    .update(applicationAccessTokens)
    .set({ lastUsedAt: now })
    .where(eq(applicationAccessTokens.id, row.tokenId));
  return row.application;
}

/* Revokes every token of an application (on redaction, for example). */
export async function revokeAccessTokens(tx: Database, applicationId: string, now: Date) {
  await tx
    .update(applicationAccessTokens)
    .set({ revokedAt: now })
    .where(
      and(
        eq(applicationAccessTokens.applicationId, applicationId),
        isNull(applicationAccessTokens.revokedAt),
      ),
    );
}

function accessDenied() {
  return new AppError(
    "unauthenticated",
    "This application link is invalid or has expired. Request a new one.",
  );
}
