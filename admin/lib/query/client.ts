import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

import { isApiError, type ApiError } from "@/lib/api/errors";

/*
 * Reads retry only transient failures (network, timeout, 5xx, 429), at most
 * twice. Auth, validation and business errors are final. Mutations never
 * retry automatically: a financial or admission action is repeated only by
 * an explicit user action, reusing its idempotency key.
 *
 * onAuthError fires for any 401/403, so the app can re-check access with
 * the server (session expired, administrator suspended or permissions
 * changed) instead of showing stale screens.
 */
export function makeQueryClient(options: { onAuthError?: (error: ApiError) => void } = {}) {
  const onError = (error: unknown) => {
    if (isApiError(error) && error.isAuthError) options.onAuthError?.(error);
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: (failureCount, error) => failureCount < 2 && (!isApiError(error) || error.isTransient),
      },
      mutations: { retry: false },
    },
  });
}
