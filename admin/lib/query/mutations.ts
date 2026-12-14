"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { adminKeys } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/*
 * A change made through the API. On success the named resources are
 * refetched (lists and details both, since every key for a resource starts
 * with ["admin", adminUserId, resource]) and an optional confirmation is
 * shown. Failures are left to the caller, which shows them in the form or
 * dialog that made the request: nothing is retried automatically.
 */
export function useAdminMutation<TVariables, TResult>({
  mutationFn,
  invalidates,
  success,
}: {
  mutationFn: (variables: TVariables) => Promise<TResult>;
  invalidates: readonly string[];
  success?: string | ((result: TResult, variables: TVariables) => string);
}) {
  const queryClient = useQueryClient();
  const { identity } = useAdminContext();
  const keys = adminKeys(identity.adminUserId);
  return useMutation({
    mutationFn,
    onSuccess: async (result, variables) => {
      await Promise.all(
        invalidates.map((resource) => queryClient.invalidateQueries({ queryKey: keys.resource(resource) })),
      );
      if (success) toast.success(typeof success === "function" ? success(result, variables) : success);
    },
  });
}
