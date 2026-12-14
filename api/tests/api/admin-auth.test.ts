import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { adminInvitations, adminPermissions, adminUsers } from "@/database/schema";

import { call, createTestApp, sessionToken } from "../support/app";
import { ALL_PERMISSIONS, signInAdmin } from "../support/db";

/*
 * Every protected request: Clerk session token verified by the Clerk
 * Backend SDK (signature, expiry, issuer, authorized party, session state),
 * then mapped to an active administrator record, then permission-checked.
 */
describe("administrator authentication and authorization", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let manager: Awaited<ReturnType<typeof signInAdmin>>;
  let reader: Awaited<ReturnType<typeof signInAdmin>>;

  beforeAll(async () => {
    t = await createTestApp();
    manager = await signInAdmin(t.db, ALL_PERMISSIONS);
    reader = await signInAdmin(t.db, ["academy.applications.read"]);
  });
  afterAll(() => t.app.close());

  const me = (token?: string, headers: Record<string, string> = {}) =>
    call(t.app, { method: "GET", url: "/v1/admin/me", token, headers });

  it("accepts a valid session for an active administrator", async () => {
    const response = await me(sessionToken(manager.clerkUserId));
    expect(response.status).toBe(200);
    expect(response.body!.data).toMatchObject({
      adminUserId: manager.adminUserId,
      displayName: expect.stringMatching(/^Admin \d+$/),
    });
    expect(response.body!.data.permissions).toContain("platform.users.manage");
  });

  it("refuses requests without a well-formed bearer token", async () => {
    expect((await me()).status).toBe(401);
    expect((await me(undefined, { authorization: "Basic abc" })).status).toBe(401);
    expect((await me(undefined, { authorization: `Bearer ${"a".repeat(9000)}` })).status).toBe(401);
    expect((await me("not-a-jwt")).body!.error.code).toBe("unauthenticated");
  });

  it("refuses forged, expired, future, foreign-issuer and foreign-party tokens", async () => {
    const now = Math.floor(Date.now() / 1000);
    const cases = {
      forged: sessionToken(manager.clerkUserId, {}, { wrongKey: true }),
      expired: sessionToken(manager.clerkUserId, {
        exp: now - 120,
        iat: now - 300,
        nbf: now - 300,
      }),
      notYetValid: sessionToken(manager.clerkUserId, { nbf: now + 600, iat: now }),
      otherIssuer: sessionToken(manager.clerkUserId, { iss: "https://clerk.other.example" }),
      otherParty: sessionToken(manager.clerkUserId, { azp: "https://evil.example" }),
      pendingTasks: sessionToken(manager.clerkUserId, { sts: "pending" }),
      noSession: sessionToken(manager.clerkUserId, { sid: undefined }),
      jwtTemplate: sessionToken(manager.clerkUserId, {}, { category: "cl_B7d4PD222AAA" }),
    };
    for (const [name, token] of Object.entries(cases)) {
      const response = await me(token);
      expect({ name, status: response.status }).toEqual({ name, status: 401 });
    }
  });

  it("refuses a valid Clerk user who is not an administrator", async () => {
    const response = await me(sessionToken("user_stranger"));
    expect(response).toMatchObject({ status: 403, body: { error: { code: "forbidden" } } });
  });

  it("refuses a suspended administrator on their next request", async () => {
    const victim = await signInAdmin(t.db, ALL_PERMISSIONS);
    const token = sessionToken(victim.clerkUserId);
    expect((await me(token)).status).toBe(200);
    const suspended = await call(t.app, {
      method: "POST",
      url: `/v1/admin/users/${victim.adminUserId}/suspension`,
      token: sessionToken(manager.clerkUserId),
      payload: { reason: "test" },
    });
    expect(suspended.status).toBe(204);
    expect((await me(token)).status).toBe(403);
  });

  it("enforces each operation's permission", async () => {
    const token = sessionToken(reader.clerkUserId);
    expect(
      (await call(t.app, { method: "GET", url: "/v1/admin/academy/applications", token })).status,
    ).toBe(200);
    for (const [method, url] of [
      ["GET", "/v1/admin/users"],
      ["GET", "/v1/admin/settings"],
      ["GET", "/v1/admin/audit"],
      ["GET", "/v1/admin/academy/payment-issues"],
      ["GET", "/v1/admin/academy/locations"],
    ] as const) {
      const response = await call(t.app, { method, url, token });
      expect({ url, status: response.status, code: response.body?.error?.code }).toEqual({
        url,
        status: 403,
        code: "forbidden",
      });
    }
  });

  it("refuses self-escalation and removing the last manager", async () => {
    const self = await call(t.app, {
      method: "PUT",
      url: `/v1/admin/users/${reader.adminUserId}/permissions`,
      token: sessionToken(reader.clerkUserId),
      payload: { permissions: ["platform.users.manage"] },
    });
    expect(self.status).toBe(403);
    const selfSuspend = await call(t.app, {
      method: "POST",
      url: `/v1/admin/users/${manager.adminUserId}/suspension`,
      token: sessionToken(manager.clerkUserId),
      payload: {},
    });
    expect(selfSuspend).toMatchObject({ status: 409, body: { error: { code: "conflict" } } });
  });

  it("links an invited user on first sign-in, through the invitation flow", async () => {
    const invited = await call(t.app, {
      method: "POST",
      url: "/v1/admin/invitations",
      token: sessionToken(manager.clerkUserId),
      payload: {
        email: "new.admin@example.test",
        displayName: "New Admin",
        permissions: ["academy.applications.read"],
      },
    });
    expect(invited.status).toBe(201);
    const [invitation] = await t.db
      .select()
      .from(adminInvitations)
      .where(eq(adminInvitations.email, "new.admin@example.test"));
    expect(t.identity.invitations.at(-1)).toMatchObject({
      email: "new.admin@example.test",
      adminInvitationId: invitation.id,
      expiresInDays: 7,
    });
    t.identity.addUser({
      id: "user_new",
      verifiedEmails: ["new.admin@example.test"],
      adminInvitationId: invitation.id,
    });
    const response = await me(sessionToken("user_new"));
    expect(response.status).toBe(200);
    expect(response.body!.data.permissions).toEqual(["academy.applications.read"]);
    const [linked] = await t.db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.clerkUserId, "user_new"));
    expect(linked.status).toBe("active");
  });

  it("publishes the namespaced permission catalogue", async () => {
    const response = await call(t.app, {
      method: "GET",
      url: "/v1/admin/permissions",
      token: sessionToken(reader.clerkUserId),
    });
    expect(response.status).toBe(200);
    expect(response.body!.data).toContainEqual({
      key: "academy.payments.manage",
      namespace: "academy",
      description: expect.any(String),
    });
    expect(response.body!.data.map((p: { key: string }) => p.key)).not.toContain("admins.manage");
  });

  it("grants nothing for a stored permission name outside the catalogue", async () => {
    const legacy = await signInAdmin(t.db, []);
    await t.db
      .insert(adminPermissions)
      .values({ adminUserId: legacy.adminUserId, permission: "admins.manage" });
    const token = sessionToken(legacy.clerkUserId);
    expect((await me(token)).body!.data.permissions).toEqual([]);
    expect((await call(t.app, { method: "GET", url: "/v1/admin/users", token })).status).toBe(403);
  });

  it("rejects malformed identifiers before reaching the database", async () => {
    const response = await call(t.app, {
      method: "GET",
      url: "/v1/admin/academy/applications/not-a-uuid",
      token: sessionToken(manager.clerkUserId),
    });
    expect(response).toMatchObject({ status: 400, body: { error: { code: "validation_failed" } } });
  });
});

describe("without Clerk configured", () => {
  it("answers 503 on admin endpoints and still serves public ones", async () => {
    const t = await createTestApp({ identity: null, verifyToken: null });
    try {
      const admin = await call(t.app, { method: "GET", url: "/v1/admin/me", token: "x" });
      expect(admin).toMatchObject({ status: 503, body: { error: { code: "unavailable" } } });
      expect((await call(t.app, { method: "GET", url: "/v1/public/academy/intakes" })).status).toBe(
        200,
      );
    } finally {
      await t.app.close();
    }
  });
});
