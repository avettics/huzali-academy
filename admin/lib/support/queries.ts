"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PaginationState } from "@tanstack/react-table";

import { unwrap } from "@/lib/api/client";
import type { SupportStatus } from "@/lib/api/types";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { pageQuery, toPage } from "@/lib/query/paged";
import { useAdminContext } from "@/providers/admin-providers";

/* Reads for support contributions (platform.support.manage). */

export function useSupportSummary() {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.support, { summary: true }),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/support/summary", { signal })),
  });
}

/* A page, newest first (filtering, search and paging run on the API). */
export function useSupportContributions(filter: { status?: SupportStatus[]; search?: string }, page: PaginationState) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.support, { ...filter, ...page }),
    queryFn: async ({ signal }) => {
      const rows = await unwrap(
        api.GET("/v1/admin/support/contributions", {
          params: {
            query: {
              status: filter.status?.length ? filter.status.join(",") : undefined,
              search: filter.search || undefined,
              ...pageQuery(page),
            },
          },
          signal,
        }),
      );
      return toPage(rows, page);
    },
    placeholderData: keepPreviousData,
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
