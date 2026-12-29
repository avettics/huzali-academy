"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PaginationState } from "@tanstack/react-table";

import { unwrap } from "@/lib/api/client";
import type { EnquiryKind, EnquiryStatus } from "@/lib/api/types";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { pageQuery, toPage } from "@/lib/query/paged";
import { useAdminContext } from "@/providers/admin-providers";

/* Reads for the website's enquiries (partnership requests and contact messages). */

type EnquiryFilter = { kind?: EnquiryKind; status?: EnquiryStatus[]; search?: string };

/* A page, newest first (filtering, search and paging run on the API). */
export function useEnquiries(filter: EnquiryFilter, page: PaginationState) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.enquiries, { ...filter, ...page }),
    queryFn: async ({ signal }) => {
      const rows = await unwrap(
        api.GET("/v1/admin/enquiries", {
          params: {
            query: {
              kind: filter.kind,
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
export function useEnquiry(enquiryId: string) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).detail(RESOURCES.enquiries, enquiryId),
    queryFn: ({ signal }) =>
      unwrap(api.GET("/v1/admin/enquiries/{enquiryId}", { params: { path: { enquiryId } }, signal })),
    refetchOnWindowFocus: false,
  });
}
