// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { resolveAdminAccess } from "@/lib/auth/admin-access";

import { fixtureIdentity, hangingFetch, jsonResponse } from "./fixtures";

const opts = (fetch: (r: Request) => Promise<Response>) => ({
  baseUrl: "http://api.test",
  fetch: vi.fn(fetch) as unknown as typeof globalThis.fetch,
});

describe("server access gate", () => {
  it("lets an active administrator in with the identity from the API", async () => {
    const identity = fixtureIdentity(["platform.audit.read"]);
    expect(
      await resolveAdminAccess(
        "t",
        opts(async () => jsonResponse({ data: identity })),
      ),
    ).toEqual({ status: "ok", identity });
  });
  it("does not call the API without a token", async () => {
    const fetch = vi.fn();
    expect(await resolveAdminAccess(null, { fetch })).toEqual({ status: "unauthenticated" });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("maps 401 to unauthenticated", async () => {
    const result = await resolveAdminAccess(
      "t",
      opts(async () => jsonResponse({ error: { code: "unauthenticated", message: "m" } }, { status: 401 })),
    );
    expect(result).toEqual({ status: "unauthenticated" });
  });
  it("maps 403 (not an administrator, suspended) to forbidden without any reason", async () => {
    const result = await resolveAdminAccess(
      "t",
      opts(async () =>
        jsonResponse({ error: { code: "forbidden", message: "Administrator is suspended." } }, { status: 403 }),
      ),
    );
    expect(result).toEqual({ status: "forbidden" });
  });
  it("maps 5xx to unavailable with the request id", async () => {
    const result = await resolveAdminAccess(
      "t",
      opts(async () =>
        jsonResponse({ error: { code: "unavailable", message: "m", requestId: "r-9" } }, { status: 503 }),
      ),
    );
    expect(result).toEqual({ status: "unavailable", requestId: "r-9" });
  });
  it("maps network failures and timeouts to unavailable", async () => {
    expect(
      await resolveAdminAccess(
        "t",
        opts(async () => Promise.reject(new TypeError("fetch failed"))),
      ),
    ).toMatchObject({ status: "unavailable" });
    expect(await resolveAdminAccess("t", { ...opts(hangingFetch), timeoutMs: 10 })).toMatchObject({
      status: "unavailable",
    });
  });
});
