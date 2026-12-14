"use client";

import { AccessDeniedState } from "@/components/shared/states";
import { Page } from "@/components/shared/page";
import { useAdminIdentity } from "@/hooks/use-admin-identity";
import { hasPermission, type Permission } from "@/lib/permissions/permissions";

/*
 * Shows a page only to administrators holding one of `permission`. The
 * navigation already hides what they can't use; this covers direct links.
 * Presentation only: the API refuses the underlying requests regardless.
 */
export function RequirePermission({
  permission,
  children,
}: {
  permission: Permission | readonly Permission[];
  children: React.ReactNode;
}) {
  const { data: identity } = useAdminIdentity();
  if (!hasPermission(identity, permission)) {
    return (
      <Page>
        <AccessDeniedState headingLevel={1} />
      </Page>
    );
  }
  return children;
}

/* Whether the signed-in administrator holds `permission` (for showing actions). */
export function useCan(permission: Permission | readonly Permission[]): boolean {
  const { data: identity } = useAdminIdentity();
  return hasPermission(identity, permission);
}
