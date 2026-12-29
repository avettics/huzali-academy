"use client";

import { useClerk } from "@clerk/nextjs";
import { useMemo } from "react";

import { useAdminIdentity } from "@/hooks/use-admin-identity";
import { usePermissionSync } from "@/hooks/use-permission-sync";
import { visibleNavigation } from "@/lib/permissions/navigation";
import { useAdminContext } from "@/providers/admin-providers";

import { NotificationBell } from "./notification-bell";
import { ShellFrame } from "./shell-frame";

/* The authenticated shell: navigation filtered by the administrator's current permissions. */
export function AdminShell({ defaultOpen, children }: { defaultOpen: boolean; children: React.ReactNode }) {
  usePermissionSync();
  const { data: identity } = useAdminIdentity();
  const { signOut } = useAdminContext();
  const clerk = useClerk();
  const sections = useMemo(() => visibleNavigation(identity), [identity]);
  return (
    <ShellFrame
      sections={sections}
      user={{ name: identity.displayName, email: identity.email }}
      defaultOpen={defaultOpen}
      onAccount={() => clerk.openUserProfile()}
      onSignOut={() => void signOut()}
      headerActions={<NotificationBell />}
    >
      {children}
    </ShellFrame>
  );
}
