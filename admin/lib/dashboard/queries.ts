"use client";

import { useQuery } from "@tanstack/react-query";

import { unwrap } from "@/lib/api/client";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/*
 * The dashboard summary (and the header's notifications). Each part is null
 * when the administrator lacks its permission. Refreshed every minute.
 */
export function useOverview() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).resource(RESOURCES.overview),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/overview", { signal })),
    refetchInterval: 60_000,
  });
}
