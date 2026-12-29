"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { unwrap } from "@/lib/api/client";
import { RESOURCES, adminKeys } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

export function useAdministrators() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.administrators),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/users", { signal })),
  });
}

export function useAdminInvitations() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.invitations),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/invitations", { signal })),
  });
}

/* What each permission allows, in the API's words (cached for an hour). */
export function usePermissionCatalogue() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).resource(RESOURCES.permissionCatalogue),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/permissions", { signal })),
    staleTime: 60 * 60_000,
  });
}

export function useSettings() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.settings),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/settings", { signal })),
  });
}

/* The audit log, newest first, a page at a time ("Load more" follows the cursor). */
export function useAuditLog() {
  const { api, identity } = useAdminContext();
  return useInfiniteQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.audit),
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        api.GET("/v1/admin/audit", {
          params: { query: { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) } },
          signal,
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}
