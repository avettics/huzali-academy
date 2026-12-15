"use client";

import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import type { NavSection } from "@/lib/permissions/navigation";

import { AppSidebar } from "./app-sidebar";
import { BreadcrumbTrailProvider } from "./breadcrumbs";
import { SiteHeader } from "./site-header";

export type ShellUser = { name: string; email: string };

/*
 * The sidebar-07 layout itself, free of authentication so it can be
 * rendered with fixtures in tests. AdminShell supplies the real data.
 */
export function ShellFrame({
  sections,
  user,
  defaultOpen = true,
  onAccount,
  onSignOut,
  headerActions,
  children,
}: {
  sections: NavSection[];
  user: ShellUser;
  defaultOpen?: boolean;
  onAccount?: () => void;
  onSignOut: () => void;
  /* Extra header controls beside the theme toggle (the notification bell). */
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <AppSidebar sections={sections} user={user} onAccount={onAccount} onSignOut={onSignOut} />
      <SidebarInset className="min-w-0">
        <BreadcrumbTrailProvider>
          <SiteHeader actions={headerActions} />
          <div id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
            {children}
          </div>
        </BreadcrumbTrailProvider>
      </SidebarInset>
    </SidebarProvider>
  );
}
