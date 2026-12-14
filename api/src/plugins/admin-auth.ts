import { verifyToken } from "@clerk/backend";
import type { FastifyRequest } from "fastify";

import type { AdminContext } from "@/auth/admin-context";
import { resolveActor } from "@/auth/actor";
import type { IdentityProvider } from "@/auth/identity";
import type { Database } from "@/database/types";
import { AppError } from "@/shared/errors";

declare module "fastify" {
  interface FastifyRequest {
    adminContext: AdminContext | null;
  }
}

/* Verifies a session token; returns the Clerk user id, or null if invalid. */
export type TokenVerifier = (token: string) => Promise<string | null>;

/*
 * Clerk session-token verification with the Clerk Backend SDK: signature
 * (networkless with CLERK_JWT_KEY, else Clerk's JWKS), expiry and not-before,
 * the issuer (the instance's frontend API), and the authorized party (the
 * admin portal's origin), so a token minted for another site is refused.
 * Sessions with unfinished tasks (such as required MFA set-up) are refused,
 * and so are JWT-template tokens, which the SDK would otherwise accept: only
 * genuine session tokens (short-lived, standard claims) open the admin API.
 */
/* Clerk's header category for session tokens (as opposed to JWT templates or machine tokens). */
const SESSION_TOKEN_CATEGORY = "cl_B7d4PD111AAA";

function headerCategory(token: string): unknown {
  try {
    return (
      JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8")) as {
        cat?: unknown;
      }
    ).cat;
  } catch {
    return undefined;
  }
}

export function clerkTokenVerifier(options: {
  secretKey: string;
  jwtKey?: string;
  issuer: string;
  authorizedParties: string[];
}): TokenVerifier {
  return async (token) => {
    if (headerCategory(token) !== SESSION_TOKEN_CATEGORY) return null;
    try {
      const result = await verifyToken(token, {
        secretKey: options.secretKey,
        jwtKey: options.jwtKey,
        issuer: options.issuer,
        authorizedParties: options.authorizedParties,
      });
      // The SDK returns the verified claims and throws on any failure.
      const payload = result as unknown as Record<string, unknown> | null;
      if (!payload || typeof payload !== "object" || "errors" in payload) return null;
      if (typeof payload.sub !== "string" || typeof payload.sid !== "string") return null;
      if (payload.sts !== undefined && payload.sts !== "active") return null;
      return payload.sub;
    } catch {
      return null;
    }
  };
}

const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

/*
 * Runs before every /v1/admin request (before the body is even read).
 * A valid Clerk session proves identity only: the request continues only
 * if that identity maps to an active administrator record. Each service
 * then checks its permission, and re-checks it inside its transaction.
 */
export function adminAuthentication(deps: {
  db: Database;
  identity: IdentityProvider | null;
  verifyToken: TokenVerifier | null;
}) {
  return async function authenticate(request: FastifyRequest) {
    if (!deps.identity || !deps.verifyToken) {
      throw new AppError("unavailable", "Administrator sign-in is not configured.");
    }
    const header = request.headers.authorization ?? "";
    const match = header.length <= 8192 ? BEARER.exec(header) : null;
    if (!match) throw new AppError("unauthenticated", "Sign in as an administrator.");
    const userId = await deps.verifyToken(match[1]);
    if (!userId) throw new AppError("unauthenticated", "Your session is invalid or has expired.");
    const actor = await resolveActor(deps.db, deps.identity, userId);
    if (!actor) throw new AppError("forbidden", "This account is not an active administrator.");
    request.adminContext = { db: deps.db, actor };
  };
}
