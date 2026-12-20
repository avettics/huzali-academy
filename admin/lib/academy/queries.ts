"use client";

import { useQuery } from "@tanstack/react-query";

import { unwrap } from "@/lib/api/client";
import type { ApplicationStatus } from "@/lib/api/types";
import type { EnrollmentStatusKey } from "@/lib/academy/status";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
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

export function useIntakes() {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.intakes),
    queryFn: ({ signal }) => unwrap(api.GET("/v1/admin/academy/intakes", { signal })),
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

/* Recent online payments (all applications), newest first. */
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

/* Newest first, up to 200 per request (filtering and search run on the API). */
export function useApplications(filter: ApplicationFilter) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.applications, filter),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/academy/applications", {
          params: {
            query: {
              status: filter.status?.length ? filter.status.join(",") : undefined,
              search: filter.search || undefined,
              intakeId: filter.intakeId,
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

/* Most recently enrolled first, up to 200 (filtering and search run on the API). */
export function useEnrollments(filter: EnrollmentFilter) {
  const { api, keys } = useKeys();
  return useQuery({
    queryKey: keys.list(RESOURCES.enrollments, filter),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/v1/admin/academy/enrollments", {
          params: {
            query: {
              status: filter.status?.length ? filter.status.join(",") : undefined,
              search: filter.search || undefined,
              intakeId: filter.intakeId,
              limit: 200,
            },
          },
          signal,
        }),
      ),
    placeholderData: (previous) => previous,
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
