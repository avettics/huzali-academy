import { auth } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import {
  NotAnAdministratorScreen,
  ServiceUnavailableScreen,
  SessionNotVerifiedScreen,
} from "@/components/auth/access-screens";
import { ClerkNotConfigured } from "@/components/auth/clerk-not-configured";
import { AdminShell } from "@/components/layout/admin-shell";
import { ShellSkeleton } from "@/components/layout/shell-skeleton";
import { resolveAdminAccess } from "@/lib/auth/admin-access";
import { serverClerkConfigState } from "@/lib/auth/clerk-config";
import { AdminProviders } from "@/providers/admin-providers";

/*
 * Every administration page passes this gate on the server:
 *   1. Clerk keys valid, otherwise "sign-in isn't available" (no shell).
 *   2. A Clerk session, otherwise redirect to /sign-in.
 *   3. GET /v1/admin/me with the session token: the API decides whether
 *      this is an active administrator and with what permissions.
 * Nothing protected is rendered until all three pass.
 */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const state = serverClerkConfigState();
  if (!state.ok) return <ClerkNotConfigured state={state} />;
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  // Always per request: who is signed in, and the request ID the API client generates.
  await connection();
  const { userId, getToken } = await auth();
  if (!userId) redirect("/sign-in");

  const access = await resolveAdminAccess(await getToken());

  switch (access.status) {
    case "ok": {
      const sidebarState = (await cookies()).get("sidebar_state")?.value;
      return (
        <AdminProviders key={access.identity.adminUserId} identity={access.identity} clerkUserId={userId}>
          <AdminShell defaultOpen={sidebarState !== "false"}>{children}</AdminShell>
        </AdminProviders>
      );
    }
    case "unauthenticated":
      return <SessionNotVerifiedScreen />;
    case "forbidden":
      return <NotAnAdministratorScreen />;
    case "unavailable":
      return <ServiceUnavailableScreen requestId={access.requestId} />;
  }
}
