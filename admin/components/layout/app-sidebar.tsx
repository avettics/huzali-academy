"use client";

import type { ComponentProps } from "react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import type { NavSection } from "@/lib/permissions/navigation";

import { Brand } from "./brand";
import { NavMain } from "./nav-main";
import { NavUser } from "./nav-user";

/*
 * sidebar-07: icon-collapsible sidebar, brand header (replacing the team switcher), navigation, account footer, rail.
 * Header and footer are divided from the navigation by full-width lines; the header's
 * line continues the page header's bottom border (both h-14). All of it is one
 * navigation landmark. On a phone it is a sheet, which closes once a page is chosen.
 */
export function AppSidebar({
  sections,
  user,
  onAccount,
  onSignOut,
  ...props
}: ComponentProps<typeof Sidebar> & {
  sections: NavSection[];
  user: { name: string; email: string };
  onAccount?: () => void;
  onSignOut: () => void;
}) {
  const { setOpenMobile } = useSidebar();
  const closeSheet = () => setOpenMobile(false);
  return (
    <Sidebar collapsible="icon" {...props}>
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
        <SidebarHeader className="h-14 justify-center border-b border-sidebar-border px-3 group-data-[collapsible=icon]:px-2">
          <Brand collapsible onClick={closeSheet} />
        </SidebarHeader>
        <SidebarContent>
          <NavMain sections={sections} onNavigate={closeSheet} />
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border">
          <NavUser user={user} onAccount={onAccount} onSignOut={onSignOut} />
        </SidebarFooter>
      </nav>
      <SidebarRail />
    </Sidebar>
  );
}
