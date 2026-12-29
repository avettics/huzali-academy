"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { isApiError } from "@/lib/api/errors";
import { adminKeys, RESOURCES, type Resource } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/* Every change is audited and can move a dashboard figure, so these are always refreshed too. */
const ALWAYS: readonly Resource[] = [RESOURCES.audit, RESOURCES.overview];

/*
 * Whether a failed change means the screen may no longer match the records:
 * someone else changed them first (404, 409), or the answer was lost, so the
 * change may have been made (network failure, timeout, 5xx).
 */
export function mayBeOutOfDate(error: unknown): boolean {
  if (!isApiError(error)) return true;
  return error.status === 404 || error.status === 409 || error.status === 0 || error.status >= 500;
}

/*
 * A change made through the API. On success the named resources are
 * refetched (lists and details both, since every key for a resource starts
 * with ["admin", adminUserId, resource]) and an optional confirmation is
 * shown.
 *
 * Nothing is retried automatically and nothing is updated optimistically:
 * the screen changes only once the API has answered. Failures are shown by
 * the form or dialog that made the request (mutateAsync); an action started
 * straight from a button (mutate) passes `failure`, so its error is never
 * lost.
 */
export function useAdminMutation<TVariables, TResult>({
  mutationFn,
  invalidates,
  success,
  failure,
}: {
  mutationFn: (variables: TVariables) => Promise<TResult>;
  invalidates: readonly Resource[];
  success?: string | ((result: TResult, variables: TVariables) => string);
  /* Shown as a notification when it fails and the API gives no message of its own. */
  failure?: string;
}) {
  const queryClient = useQueryClient();
  const { identity } = useAdminContext();
  const keys = adminKeys(identity.adminUserId);
  const refresh = (resources: readonly Resource[]) =>
    Promise.all(resources.map((resource) => queryClient.invalidateQueries({ queryKey: keys.resource(resource) })));
  return useMutation({
    mutationFn,
    onSuccess: async (result, variables) => {
      // Not awaited: the form shouldn't stay open for figures outside it.
      void refresh(ALWAYS.filter((resource) => !invalidates.includes(resource)));
      await refresh(invalidates);
      if (success) toast.success(typeof success === "function" ? success(result, variables) : success);
    },
    onError: (error) => {
      if (mayBeOutOfDate(error)) void refresh(invalidates);
      if (failure) toast.error(isApiError(error) ? error.message : failure);
    },
  });
}
