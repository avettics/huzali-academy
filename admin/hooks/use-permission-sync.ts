"use client";

import { useQueryClient, type Query } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useAdminIdentity } from "@/hooks/use-admin-identity";
import { adminKeys } from "@/lib/query/keys";
import { useAdminContext } from "@/providers/admin-providers";

/*
 * Keeps the cache in step with the administrator's permissions:
 *
 *   - when the server re-checks access (after a 401/403), its answer replaces
 *     the browser's copy at once, instead of at the next five-minute refresh;
 *   - when the permissions differ from before, data fetched under the old
 *     ones is dropped, and what is on screen is fetched again.
 */
export function usePermissionSync() {
  const queryClient = useQueryClient();
  const { identity: verified } = useAdminContext();
  const { data: current } = useAdminIdentity();
  const permissions = [...current.permissions].sort().join(" ");
  const lastVerified = useRef(verified);
  const lastPermissions = useRef(permissions);

  useEffect(() => {
    if (lastVerified.current === verified) return;
    lastVerified.current = verified;
    queryClient.setQueryData(adminKeys(verified.adminUserId).me(), verified);
  }, [queryClient, verified]);

  useEffect(() => {
    if (lastPermissions.current === permissions) return;
    lastPermissions.current = permissions;
    const notMe = (query: Query) => query.queryKey[2] !== "me";
    queryClient.removeQueries({ predicate: notMe, type: "inactive" });
    void queryClient.invalidateQueries({ predicate: notMe });
  }, [queryClient, permissions]);
}
