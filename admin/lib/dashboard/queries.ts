"use client";

import { skipToken, useQuery } from "@tanstack/react-query";

import { useHydrated } from "@/hooks/use-hydrated";
import { unwrap } from "@/lib/api/client";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/*
 * The dashboard summary (and the header's notifications). Each part is null
 * when the administrator lacks its permission. Refreshed every minute.
 *
 * The notifications become active before the page beside them, so their
 * answer can be here while the page is still being hydrated. The page must
 * then start as the server rendered it: loading.
 */
export function useOverview() {
  const { api, identity } = useAdminContext();
  const hydrated = useHydrated();
  const key = adminKeys(identity.adminUserId).resource(RESOURCES.overview);
  return useQuery({
    queryKey: hydrated ? key : [...key, "hydrating"],
    queryFn: hydrated ? ({ signal }) => unwrap(api.GET("/v1/admin/overview", { signal })) : skipToken,
    refetchInterval: 60_000,
  });
}

/*
 * The latest audit entries for the dashboard's Recent activity. Only asked
 * for when the administrator may read the audit log (the API enforces it).
 */
export function useRecentActivity(enabled: boolean) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.audit, { recent: 6 }),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/audit", { params: { query: { limit: 6 } }, signal })),
    enabled,
    refetchInterval: 60_000,
  });
}
