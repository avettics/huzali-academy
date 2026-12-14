import { KeyRoundIcon } from "lucide-react";

import { AccessScreen } from "@/components/layout/access-screen";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import type { ClerkConfigState } from "@/lib/auth/clerk-config";

/* Shown instead of any protected content when Clerk keys are absent or unsafe. Never a bypass. */
export function ClerkNotConfigured({ state }: { state: Extract<ClerkConfigState, { ok: false }> }) {
  return (
    <AccessScreen>
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <KeyRoundIcon />
          </EmptyMedia>
          <EmptyTitle role="heading" aria-level={1}>
            Sign-in isn’t available
          </EmptyTitle>
          <EmptyDescription>
            {state.reason === "production-key-on-localhost"
              ? "This local copy is configured with production sign-in keys, which are never used for local development. Use the Clerk development instance’s keys."
              : "Sign-in hasn’t been configured for this copy of Huzali Admin, so administration pages can’t be opened."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </AccessScreen>
  );
}
