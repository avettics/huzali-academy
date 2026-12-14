// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { createApiClient, unwrap } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

import { fixtureIdentity, hangingFetch, jsonResponse } from "./fixtures";

const BASE = "http://api.test";

function clientWith(
  fetchImpl: (request: Request) => Promise<Response>,
  opts: { token?: string | null; timeoutMs?: number } = {},
) {
  const fetch = vi.fn(fetchImpl);
  const api = createApiClient({
    baseUrl: BASE,
    getToken: async () => (opts.token === undefined ? "session-token" : opts.token),
    timeoutMs: opts.timeoutMs,
    fetch: fetch as unknown as typeof globalThis.fetch,
  });
  return { api, fetch };
}

describe("API client", () => {
  it("sends the Clerk session token and a request id, and returns the envelope data", async () => {
    const identity = fixtureIdentity(["academy.applications.read"]);
    const { api, fetch } = clientWith(async () => jsonResponse({ data: identity }));

    const data = await unwrap(api.GET("/v1/admin/me"));

    expect(data).toEqual(identity);
    const request = fetch.mock.calls[0][0];
    expect(request.url).toBe(`${BASE}/v1/admin/me`);
    expect(request.headers.get("authorization")).toBe("Bearer session-token");
    expect(request.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("uses a new request id for every request", async () => {
    const { api, fetch } = clientWith(async () => jsonResponse({ data: fixtureIdentity() }));
    await unwrap(api.GET("/v1/admin/me"));
    await unwrap(api.GET("/v1/admin/me"));
    const [a, b] = fetch.mock.calls.map(([r]) => r.headers.get("x-request-id"));
    expect(a).not.toBe(b);
  });

  it("omits the authorization header when there is no session", async () => {
    const { api, fetch } = clientWith(async () => jsonResponse({ data: fixtureIdentity() }), { token: null });
    await unwrap(api.GET("/v1/admin/me"));
    expect(fetch.mock.calls[0][0].headers.has("authorization")).toBe(false);
  });

  it("turns the API error envelope into an ApiError with code, message, issues and request id", async () => {
    const { api } = clientWith(async () =>
      jsonResponse(
        {
          error: {
            code: "validation_failed",
            message: "The request is invalid.",
            details: { issues: [{ path: "displayName", message: "Required." }] },
            requestId: "req-123",
          },
        },
        { status: 400 },
      ),
    );
    const error = await unwrap(api.GET("/v1/admin/me")).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: "validation_failed",
      message: "The request is invalid.",
      requestId: "req-123",
    });
    expect((error as ApiError).issues).toEqual([{ path: "displayName", message: "Required." }]);
    expect((error as ApiError).isTransient).toBe(false);
  });

  it("falls back to a readable message when the error body is not the API's", async () => {
    const { api } = clientWith(
      async () => new Response("<html>Bad gateway</html>", { status: 502, headers: { "x-request-id": "edge-1" } }),
    );
    const error = (await unwrap(api.GET("/v1/admin/me")).catch((e: unknown) => e)) as ApiError;
    expect(error.status).toBe(502);
    expect(error.code).toBe("unavailable");
    expect(error.message).toMatch(/unavailable/i);
    expect(error.requestId).toBe("edge-1");
    expect(error.isTransient).toBe(true);
  });

  it.each([
    [401, true],
    [403, true],
    [404, false],
  ])("marks %i as an auth error: %s", async (status, auth) => {
    const { api } = clientWith(async () => jsonResponse({ error: { code: "x", message: "m" } }, { status }));
    const error = (await unwrap(api.GET("/v1/admin/me")).catch((e: unknown) => e)) as ApiError;
    expect(error.isAuthError).toBe(auth);
  });

  it("reports a network failure as status 0, network_error, transient", async () => {
    const { api } = clientWith(async () => {
      throw new TypeError("fetch failed");
    });
    const error = (await unwrap(api.GET("/v1/admin/me")).catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ status: 0, code: "network_error" });
    expect(error.isTransient).toBe(true);
  });

  it("times out slow requests", async () => {
    const { api } = clientWith(hangingFetch, { timeoutMs: 20 });
    const error = (await unwrap(api.GET("/v1/admin/me")).catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ status: 0, code: "timeout" });
    expect(error.isTransient).toBe(true);
  });

  it("cancels when the caller's signal aborts, and does not treat that as retryable", async () => {
    const { api } = clientWith(hangingFetch);
    const controller = new AbortController();
    const pending = unwrap(api.GET("/v1/admin/me", { signal: controller.signal })).catch((e: unknown) => e);
    controller.abort();
    const error = (await pending) as ApiError;
    expect(error).toMatchObject({ status: 0, code: "aborted" });
    expect(error.isTransient).toBe(false);
  });
});
