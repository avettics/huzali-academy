import { afterEach, describe, expect, it } from "vitest";

import { loadConfig } from "@/config/env";

import { ACADEMY, ADMIN, call, createTestApp } from "../support/app";

type TestApp = Awaited<ReturnType<typeof createTestApp>>;
let current: TestApp | null = null;
afterEach(async () => {
  await current?.app.close();
  current = null;
});
const start = async (...args: Parameters<typeof createTestApp>) =>
  (current = await createTestApp(...args));

describe("start-up, health and readiness", () => {
  it("serves liveness and readiness", async () => {
    const { app } = await start();
    expect(await call(app, { method: "GET", url: "/health" })).toMatchObject({
      status: 200,
      body: { data: { status: "ok" } },
    });
    expect(await call(app, { method: "GET", url: "/ready" })).toMatchObject({
      status: 200,
      body: { data: { status: "ok" } },
    });
  });

  it("reports not ready, without details, when the database is unreachable", async () => {
    const { app } = await start({
      database: {
        db: null as never,
        ping: () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.1:5432 password=secret")),
        close: async () => {},
      },
    });
    const response = await call(app, { method: "GET", url: "/ready" });
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ error: { code: "unavailable", message: "Not ready." } });
    expect(JSON.stringify(response.body)).not.toMatch(/ECONNREFUSED|secret|5432/);
  });

  it("closes the database when the server closes (graceful shutdown)", async () => {
    const test = await createTestApp();
    expect(test.isClosed()).toBe(false);
    await test.app.close();
    expect(test.isClosed()).toBe(true);
  });
});

describe("request handling", () => {
  it("returns a JSON 404 for unknown endpoints, with a request id", async () => {
    const { app } = await start();
    const response = await call(app, { method: "GET", url: "/v1/nothing" });
    expect(response.status).toBe(404);
    expect(response.body!.error).toMatchObject({ code: "not_found" });
    expect(response.body!.error.requestId).toBe(response.headers["x-request-id"]);
  });

  it("echoes a well-formed x-request-id and replaces a malformed one", async () => {
    const { app } = await start();
    const good = await call(app, {
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "abc12345-req" },
    });
    expect(good.headers["x-request-id"]).toBe("abc12345-req");
    const bad = await call(app, {
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "<script>\n" },
    });
    expect(bad.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("sets secure headers and no-store caching by default", async () => {
    const { app } = await start();
    const { headers } = await call(app, { method: "GET", url: "/health" });
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["strict-transport-security"]).toBeDefined();
    expect(headers["content-security-policy"]).toContain("default-src 'none'");
    expect(headers["cache-control"]).toBe("no-store");
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  it("refuses oversized, non-JSON and malformed bodies with the error envelope", async () => {
    const { app } = await start();
    const url = "/v1/public/academy/applications";
    const big = await call(app, {
      method: "POST",
      url,
      payload: { fullName: "x".repeat(40_000), phone: "1" },
    });
    expect(big).toMatchObject({ status: 413, body: { error: { code: "payload_too_large" } } });
    const text = await call(app, {
      method: "POST",
      url,
      payload: "hello",
      headers: { "content-type": "text/plain" },
    });
    expect(text).toMatchObject({
      status: 415,
      body: { error: { code: "unsupported_media_type" } },
    });
    const broken = await call(app, {
      method: "POST",
      url,
      payload: "{not json",
      headers: { "content-type": "application/json" },
    });
    expect(broken).toMatchObject({ status: 400, body: { error: { code: "bad_request" } } });
  });

  it("returns field-level validation errors", async () => {
    const { app } = await start();
    const response = await call(app, {
      method: "POST",
      url: "/v1/public/academy/applications",
      payload: { fullName: "" },
    });
    expect(response.status).toBe(400);
    expect(response.body!.error.code).toBe("validation_failed");
    expect(response.body!.error.details.issues.length).toBeGreaterThan(0);
  });

  it("hides internal errors behind a generic 500", async () => {
    const { app } = await start({
      database: {
        db: {
          select: () => {
            throw new Error("relation secret_table does not exist");
          },
        } as never,
        ping: async () => {},
        close: async () => {},
      },
    });
    const response = await call(app, { method: "GET", url: "/v1/public/academy/intakes" });
    expect(response.status).toBe(500);
    expect(response.body!.error).toMatchObject({ code: "internal_error" });
    expect(JSON.stringify(response.body)).not.toContain("secret_table");
  });
});

describe("CORS", () => {
  const preflight = (origin: string, url: string, headers = "content-type") => ({
    method: "OPTIONS" as const,
    url,
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": headers,
    },
  });

  it("allows the Academy site on public Academy endpoints only", async () => {
    const { app } = await start();
    const ok = await app.inject(preflight(ACADEMY, "/v1/public/academy/applications"));
    expect(ok.statusCode).toBe(204);
    expect(ok.headers["access-control-allow-origin"]).toBe(ACADEMY);
    expect(ok.headers["access-control-allow-credentials"]).toBeUndefined();
    const admin = await app.inject(preflight(ACADEMY, "/v1/admin/me", "authorization"));
    expect(admin.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows the admin portal on admin endpoints only, including the authorization header", async () => {
    const { app } = await start();
    const ok = await app.inject(
      preflight(ADMIN, "/v1/admin/academy/locations", "authorization,idempotency-key,content-type"),
    );
    expect(ok.headers["access-control-allow-origin"]).toBe(ADMIN);
    expect(ok.headers["access-control-allow-headers"]).toContain("authorization");
    expect(ok.headers["access-control-allow-headers"]).toContain("idempotency-key");
    const pub = await app.inject(preflight(ADMIN, "/v1/public/academy/applications"));
    expect(pub.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("never allows other origins, wildcards, or cross-origin health checks", async () => {
    const { app } = await start();
    for (const url of ["/v1/public/academy/intakes", "/v1/admin/me", "/health"]) {
      const evil = await app.inject({
        method: "GET",
        url,
        headers: { origin: "https://evil.example" },
      });
      expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
    }
    const health = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: ACADEMY },
    });
    expect(health.headers["access-control-allow-origin"]).toBeUndefined();
    const get = await app.inject({
      method: "GET",
      url: "/v1/public/academy/intakes",
      headers: { origin: ACADEMY },
    });
    expect(get.headers["access-control-allow-origin"]).toBe(ACADEMY);
    expect(get.headers["access-control-expose-headers"]).toContain("x-request-id");
  });
});

describe("OpenAPI", () => {
  it("documents every route, with security on admin operations only", async () => {
    const { app } = await start();
    const { status, body } = await call(app, { method: "GET", url: "/openapi.json" });
    expect(status).toBe(200);
    expect(body!.openapi).toBe("3.1.0");
    const paths = body!.paths as Record<string, Record<string, { security?: unknown[] }>>;
    const operations = Object.entries(paths).flatMap(([path, ops]) =>
      Object.entries(ops).map(([method, op]) => ({ path, method, op })),
    );
    expect(operations.length).toBeGreaterThan(50);
    for (const { path, op } of operations) {
      if (path.startsWith("/v1/admin")) expect(op.security).toEqual([{ clerkSession: [] }]);
      if (path.startsWith("/v1/public")) expect(op.security).toEqual([]);
    }
    expect(paths["/v1/public/academy/applications"].post).toBeDefined();
    expect(paths["/v1/admin/academy/payment-attempts/{attemptId}/check"].post).toBeDefined();
    expect(paths["/v1/public/academy/applications/current/payment"].post).toBeDefined();
    // Webhooks are not part of the documented client API.
    expect(Object.keys(paths).some((p) => p.startsWith("/v1/webhooks"))).toBe(false);
    expect(body!.components.securitySchemes.clerkSession).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
  });

  it("does not serve docs when disabled", async () => {
    const { app } = await start({ config: { apiDocs: false } });
    expect((await call(app, { method: "GET", url: "/openapi.json" })).status).toBe(404);
    expect((await app.inject({ method: "GET", url: "/docs" })).statusCode).toBe(404);
  });
});

describe("environment validation", () => {
  const base = { DATABASE_URL: "postgres://localhost/x", RATE_LIMIT_SECRET: "s".repeat(32) };

  it("applies defaults for local development", () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      env: "development",
      port: 4000,
      academyUrl: ACADEMY,
      adminUrl: ADMIN,
      clerk: null,
      apiDocs: true,
    });
  });

  it("names missing or invalid variables without printing values", () => {
    expect(() => loadConfig({ RATE_LIMIT_SECRET: "short-secret-value" })).toThrow(
      /DATABASE_URL[\s\S]*RATE_LIMIT_SECRET/,
    );
    try {
      loadConfig({ ...base, RATE_LIMIT_SECRET: "leaky-secret-value", PORT: "99999" });
    } catch (error) {
      expect(String(error)).not.toContain("leaky-secret-value");
    }
  });

  it("requires Clerk and https origins in production, and disables docs there", () => {
    expect(() => loadConfig({ ...base, NODE_ENV: "production" })).toThrow(
      /CLERK_SECRET_KEY[\s\S]*ACADEMY_URL/,
    );
    const pk = `pk_live_${Buffer.from("clerk.huzali.example$").toString("base64")}`;
    const config = loadConfig({
      ...base,
      NODE_ENV: "production",
      CLERK_SECRET_KEY: "sk_live_x",
      CLERK_PUBLISHABLE_KEY: pk,
      ACADEMY_URL: "https://academy.example/",
      ADMIN_URL: "https://admin.example",
      API_URL: "https://api.example",
    });
    expect(config.clerk?.issuer).toBe("https://clerk.huzali.example");
    expect(config.academyUrl).toBe("https://academy.example");
    expect(config.apiDocs).toBe(false);
  });
});
