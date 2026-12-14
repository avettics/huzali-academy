import { Suspense } from "react";

import { ClerkNotConfigured } from "@/components/auth/clerk-not-configured";
import { AccessScreen } from "@/components/layout/access-screen";
import { Spinner } from "@/components/ui/spinner";
import { serverClerkConfigState } from "@/lib/auth/clerk-config";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const state = serverClerkConfigState();
  if (!state.ok) return <ClerkNotConfigured state={state} />;
  return (
    <AccessScreen>
      <div className="flex min-h-80 items-center justify-center p-2 [&_.cl-cardBox]:shadow-none [&_.cl-rootBox]:w-full">
        {/* Clerk's components read the URL, so they render at request time behind this boundary. */}
        <Suspense fallback={<Spinner className="size-6 text-muted-foreground" aria-label="Loading sign-in" />}>
          {children}
        </Suspense>
      </div>
    </AccessScreen>
  );
}
