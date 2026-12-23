"use client";

import { useQuery } from "@tanstack/react-query";

import { unwrap } from "@/lib/api/client";
import type { SupportStatus } from "@/lib/api/types";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/* Reads for support contributions (platform.support.manage). */

export function useSupportSummary() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.support, { summary: true }),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/support/summary", { signal })),
  });
}

/* Newest first, up to 200 (filtering and search run on the API). */
export function useSupportContributions(filter: { status?: SupportStatus[]; search?: string }) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.support, filter),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/support/contributions", {
          params: {
            query: {
              status: filter.status?.length ? filter.status.join(",") : undefined,
              search: filter.search || undefined,
              limit: 200,
            },
          },
          signal,
        }),
      ),
    placeholderData: (previous) => previous,
  });
}

/* Each read is recorded in the audit log, so it isn't refetched on window focus. */
export function useSupportContribution(contributionId: string) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).detail(RESOURCES.support, contributionId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/support/contributions/{contributionId}", {
          params: { path: { contributionId } },
          signal,
        }),
      ),
    refetchOnWindowFocus: false,
  });
}
