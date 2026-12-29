"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PaginationState } from "@tanstack/react-table";

import { unwrap } from "@/lib/api/client";
import type { ApplicationStatus } from "@/lib/api/types";
import type { EnrollmentStatusKey } from "@/lib/academy/status";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { pageQuery, toPage } from "@/lib/query/paged";
import { useAdminContext } from "@/providers/admin-providers";

/* Reads for the Academy: setup, admissions, enrolments and its payments. */

function useKeys() {
  const { api, identity } = useAdminContext();
  return { api, keys: adminKeys(identity.adminUserId) };
}

export function useLocations(options: { enabled?: boolean } = {}) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.locations),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/academy/locations", { signal })),
    enabled: options.enabled,
  });
}

export function useProgrammes(options: { enabled?: boolean } = {}) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.programmes),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/academy/programmes", { signal })),
    enabled: options.enabled,
  });
}

export function useProgramme(programmeId: string) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.detail(RESOURCES.programmes, programmeId),
    queryFn: ({ signal }) =>
      unwrap(api.GET("/v1/admin/academy/programmes/{programmeId}", { params: { path: { programmeId } }, signal })),
  });
}

export function useEditions(options: { enabled?: boolean } = {}) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.editions),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/academy/editions", { signal })),
    enabled: options.enabled,
  });
}

export function useIntakes(options: { enabled?: boolean } = {}) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.intakes),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/academy/intakes", { signal })),
    enabled: options.enabled,
  });
}

export function useIntake(intakeId: string) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.detail(RESOURCES.intakes, intakeId),
    queryFn: ({ signal }) =>
      unwrap(api.GET("/v1/admin/academy/intakes/{intakeId}", { params: { path: { intakeId } }, signal })),
  });
}

/* The API's limit for this list; older payments are on each application's page. */
export const PAYMENT_ATTEMPTS_LIMIT = 200;

/* The latest online payments (all applications), newest first. */
export function usePaymentAttempts() {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.paymentAttempts),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/academy/payment-attempts", { signal })),
  });
}

export function usePaymentIssues(status: "open" | "resolved") {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.paymentIssues, { status }),
    queryFn: ({ signal }) =>
      unwrap(api.GET("/v1/admin/academy/payment-issues", { params: { query: { status } }, signal })),
  });
}

export type ApplicationFilter = {
  status?: ApplicationStatus[];
  search?: string;
  intakeId?: string;
};

/* A page of applications, newest first (filtering, search and paging run on the API). */
export function useApplications(filter: ApplicationFilter, page: PaginationState) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.applications, { ...filter, ...page }),
    queryFn: async ({ signal }) => {
      const rows = await unwrap(
        api.GET("/v1/admin/academy/applications", {
          params: {
            query: {
              status: filter.status?.length ? filter.status.join(",") : undefined,
              search: filter.search || undefined,
              intakeId: filter.intakeId,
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
export function useApplication(applicationId: string) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.detail(RESOURCES.applications, applicationId),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/academy/applications/{applicationId}", {
          params: { path: { applicationId } },
          signal,
        }),
      ),
    refetchOnWindowFocus: false,
  });
}

export function useApplicationPaymentAttempts(applicationId: string, options: { enabled?: boolean } = {}) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.paymentAttempts, { applicationId }),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/academy/applications/{applicationId}/payment-attempts", {
          params: { path: { applicationId } },
          signal,
        }),
      ),
    enabled: options.enabled,
  });
}

/* An application's refunds and disputes, as Paystack reports them. */
export function useApplicationRefunds(applicationId: string) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.paymentRefunds, { applicationId }),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/academy/applications/{applicationId}/refunds", {
          params: { path: { applicationId } },
          signal,
        }),
      ),
  });
}

export type EnrollmentFilter = { status?: EnrollmentStatusKey[]; search?: string; intakeId?: string };

/* A page of enrolments, most recent first (filtering, search and paging run on the API). */
export function useEnrollments(filter: EnrollmentFilter, page: PaginationState) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.enrollments, { ...filter, ...page }),
    queryFn: async ({ signal }) => {
      const rows = await unwrap(
        api.GET("/v1/admin/academy/enrollments", {
          params: {
            query: {
              status: filter.status?.length ? filter.status.join(",") : undefined,
              search: filter.search || undefined,
              intakeId: filter.intakeId,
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

/* Classes a student of this programme offering can join, with places taken. */
export function useClassOptions(offeringId: string | null) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.detail(RESOURCES.classOptions, offeringId ?? ""),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/academy/offerings/{offeringId}/class-options", {
          params: { path: { offeringId: offeringId! } },
          signal,
        }),
      ),
    enabled: offeringId !== null,
  });
}
