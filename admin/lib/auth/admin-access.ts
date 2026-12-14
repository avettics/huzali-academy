import { createApiClient, unwrap } from "@/lib/api/client";
import { isApiError } from "@/lib/api/errors";
import type { AdminIdentity } from "@/lib/permissions/permissions";

/*
 * The outcome of asking the API who the signed-in person is. The API is the
 * authority: Clerk proves the session; /v1/admin/me decides whether that
 * person is an active Huzali administrator and with which permissions.
 */
export type AdminAccess =
  | { status: "ok"; identity: AdminIdentity }
  /* 401: token missing, expired or not accepted. */
  | { status: "unauthenticated" }
  /* 403: not an administrator, suspended or removed. No reason is exposed. */
  | { status: "forbidden" }
  /* API down, timed out or misconfigured. */
  | { status: "unavailable"; requestId?: string };

export const SERVER_IDENTITY_TIMEOUT_MS = 8_000;

export async function resolveAdminAccess(
  token: string | null | undefined,
  options: { baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<AdminAccess> {
  if (!token) return { status: "unauthenticated" };
  const api = createApiClient({
    getToken: async () => token,
    baseUrl: options.baseUrl,
    fetch: options.fetch,
    timeoutMs: options.timeoutMs ?? SERVER_IDENTITY_TIMEOUT_MS,
  });
  try {
    const identity = await unwrap(api.GET("/v1/admin/me", { cache: "no-store" }));
    return { status: "ok", identity };
  } catch (error) {
    if (isApiError(error)) {
      if (error.status === 401) return { status: "unauthenticated" };
      if (error.status === 403) return { status: "forbidden" };
      return { status: "unavailable", requestId: error.requestId };
    }
    return { status: "unavailable" };
  }
}
