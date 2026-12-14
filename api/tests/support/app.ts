import { generateKeyPairSync, createSign, randomUUID } from "node:crypto";

import type { FastifyInstance, InjectOptions } from "fastify";

import { buildApp, type AppDependencies } from "@/app";
import type { Config } from "@/config/env";
import { clerkTokenVerifier } from "@/plugins/admin-auth";

import { createTestDatabase } from "./db";
import { FakeIdentity } from "./identity";

export const ACADEMY = "http://localhost:3000";
export const ADMIN = "http://localhost:3001";
export const ISSUER = "https://clerk.test.example";

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    env: "test",
    host: "127.0.0.1",
    port: 0,
    logLevel: "silent",
    trustProxyHops: 0,
    databaseUrl: "postgres://unused",
    databasePoolMax: 1,
    clerk: null,
    rateLimitSecret: process.env.RATE_LIMIT_SECRET!,
    academyUrl: ACADEMY,
    adminUrl: ADMIN,
    apiUrl: "http://localhost:4000",
    apiDocs: true,
    paystack: null,
    ...overrides,
  };
}

/*
 * A local RSA key standing in for a Clerk instance's signing key. Tokens
 * signed with it are verified by the real Clerk Backend SDK (networkless,
 * through CLERK_JWT_KEY), so verification itself is not mocked.
 */
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const jwtPublicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
const otherKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

export function sessionToken(
  sub: string,
  claims: Record<string, unknown> = {},
  options: { wrongKey?: boolean; category?: string } = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  // Clerk session tokens carry this category in their header.
  const header = {
    alg: "RS256",
    typ: "JWT",
    kid: "ins_test",
    cat: options.category ?? "cl_B7d4PD111AAA",
  };
  const payload = {
    sub,
    sid: `sess_${randomUUID()}`,
    iss: ISSUER,
    azp: ADMIN,
    iat: now - 5,
    nbf: now - 5,
    exp: now + 60,
    v: 2,
    ...claims,
  };
  const input = `${b64(header)}.${b64(payload)}`;
  const signature = createSign("RSA-SHA256")
    .update(input)
    .sign(options.wrongKey ? otherKeys.privateKey : keys.privateKey)
    .toString("base64url");
  return `${input}.${signature}`;
}

export const verifier = clerkTokenVerifier({
  secretKey: "sk_test_unused",
  jwtKey: jwtPublicKey,
  issuer: ISSUER,
  authorizedParties: [ADMIN],
});

/* A complete API over a fresh in-process PostgreSQL, with Clerk verification on a local key. */
export async function createTestApp(
  overrides: Partial<Omit<AppDependencies, "config">> & { config?: Partial<Config> } = {},
) {
  const { client, db } = await createTestDatabase();
  let closed = false;
  const identity = new FakeIdentity();
  const database = {
    db,
    ping: async () => {
      await client.query("select 1");
    },
    close: async () => {
      closed = true;
      await client.close();
    },
  };
  const app = await buildApp({
    identity,
    verifyToken: verifier,
    ...overrides,
    config: testConfig(overrides.config),
    database: overrides.database ?? database,
    logger: false,
  });
  await app.ready();
  return { app, db, client, identity, isClosed: () => closed };
}

/* Inject helper returning parsed JSON. */
export async function call(app: FastifyInstance, options: InjectOptions & { token?: string }) {
  const { token, ...rest } = options;
  const response = await app.inject({
    ...rest,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...rest.headers },
  });
  // Tests assert on loosely shaped JSON.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const body = response.body ? (JSON.parse(response.body) as Record<string, any>) : null;
  return { status: response.statusCode, headers: response.headers, body };
}
