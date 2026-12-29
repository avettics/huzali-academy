"use client";

import { useAuth, useClerk } from "@clerk/nextjs";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { createApiClient, type ApiClient } from "@/lib/api/client";
import { openSignIn, reloadPage } from "@/lib/auth/leave";
import { sessionToken } from "@/lib/auth/session-token";
import type { AdminIdentity } from "@/lib/permissions/permissions";
import { makeQueryClient } from "@/lib/query/client";

type AdminContextValue = {
  api: ApiClient;
  /* The identity the server verified for this page load (initial data for /me). */
  identity: AdminIdentity;
  signOut: () => Promise<void>;
};

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdminContext(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error("useAdminContext must be used inside <AdminProviders>.");
  return value;
}

/*
 * Everything an authenticated page needs: the API client (with the Clerk
 * session token), a query cache that belongs to this administrator only,
 * and sign-out.
 *
 * Mounted with key={identity.adminUserId}, so another administrator always
 * gets a fresh cache. If the Clerk session changes underneath (signed out
 * or switched user in another tab), the cache is cleared and a new page is
 * loaded, so nothing of the first administrator's stays in the document.
 */
export function AdminProviders({
  identity,
  clerkUserId,
  children,
}: {
  identity: AdminIdentity;
  clerkUserId: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { userId, isLoaded } = useAuth();
  const clerk = useClerk();
  const [queryClient] = useState<QueryClient>(() => {
    // One server re-check per burst of 401/403 responses, not one per failed query.
    let refreshing = false;
    return makeQueryClient({
      onAuthError: () => {
        if (refreshing) return;
        refreshing = true;
        router.refresh();
        setTimeout(() => {
          refreshing = false;
        }, 5_000);
      },
    });
  });

  const api = useMemo(
    () => createApiClient({ getToken: () => sessionToken(clerk, clerkUserId) }),
    [clerk, clerkUserId],
  );

  const signingOut = useRef(false);
  useEffect(() => {
    if (!isLoaded || userId === clerkUserId || signingOut.current) return;
    queryClient.clear();
    if (userId) reloadPage();
    else openSignIn();
  }, [isLoaded, userId, clerkUserId, queryClient]);

  const signOut = useCallback(async () => {
    signingOut.current = true;
    queryClient.clear();
    try {
      await clerk.signOut(openSignIn);
    } finally {
      signingOut.current = false;
    }
  }, [clerk, queryClient]);

  const value = useMemo(() => ({ api, identity, signOut }), [api, identity, signOut]);

  return (
    <AdminContext.Provider value={value}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </AdminContext.Provider>
  );
}
