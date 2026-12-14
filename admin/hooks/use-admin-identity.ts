"use client";

import { useQuery } from "@tanstack/react-query";

import { unwrap } from "@/lib/api/client";
import { adminKeys } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/*
 * The signed-in administrator and their permissions. Starts from what the
 * server verified, then refreshes in the background (on focus and every
 * five minutes) so permission changes and suspensions show up without a
 * reload. A 401/403 here makes the server re-check access.
 */
export function useAdminIdentity() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).me(),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/me", { signal })),
    initialData: identity,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}
