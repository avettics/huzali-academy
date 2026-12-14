import type { AdminIdentity, Permission } from "@/lib/permissions/permissions";

/* Test fixtures only. Not real administrators. */
export function fixtureIdentity(permissions: Permission[] = [], overrides: Partial<AdminIdentity> = {}): AdminIdentity {
  return {
    adminUserId: "00000000-0000-4000-8000-000000000001",
    email: "fixture.admin@example.test",
    displayName: "Fixture Administrator",
    permissions,
    ...overrides,
  };
}

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
}

/* A fetch that never answers, rejecting (like real fetch) when its signal aborts, including if already aborted. */
export function hangingFetch(request: Request): Promise<Response> {
  return new Promise((_, reject) => {
    if (request.signal.aborted) return reject(request.signal.reason);
    request.signal.addEventListener("abort", () => reject(request.signal.reason));
  });
}
