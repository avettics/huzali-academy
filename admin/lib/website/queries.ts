"use client";

import { useQuery } from "@tanstack/react-query";

import { unwrap } from "@/lib/api/client";
import type { EnquiryKind, EnquiryStatus } from "@/lib/api/types";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/* Reads for the website's enquiries (partnership requests and contact messages). */

type EnquiryFilter = { kind?: EnquiryKind; status?: EnquiryStatus[]; search?: string };

/* Newest first, up to 200 (filtering and search run on the API). */
export function useEnquiries(filter: EnquiryFilter) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).list(RESOURCES.enquiries, filter),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/enquiries", {
          params: {
            query: {
              kind: filter.kind,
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
export function useEnquiry(enquiryId: string) {
  const { api, identity } = useAdminContext();
  return useQuery({
    queryKey: adminKeys(identity.adminUserId).detail(RESOURCES.enquiries, enquiryId),
    queryFn: ({ signal }) =>
      unwrap(api.GET("/v1/admin/enquiries/{enquiryId}", { params: { path: { enquiryId } }, signal })),
    refetchOnWindowFocus: false,
  });
}
