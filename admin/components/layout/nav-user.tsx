"use client";

import { ChevronsUpDownIcon, LogOutIcon, UserCogIcon } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/*
 * sidebar-07's account menu with the real administrator (from the API's
 * /v1/admin/me). Account opens Clerk's own profile screen (password, MFA);
 * sign-out clears this browser's cached data first.
 */
export function NavUser({
  user,
  onAccount,
  onSignOut,
}: {
  user: { name: string; email: string };
  onAccount?: () => void;
  onSignOut: () => void;
}) {
  const { isMobile } = useSidebar();
  const identity = (
    <>
      <Avatar>
        <AvatarFallback>{initialsOf(user.name)}</AvatarFallback>
      </Avatar>
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{user.name}</span>
        <span className="truncate text-xs text-muted-foreground">{user.email}</span>
      </div>
    </>
  );
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="aria-expanded:bg-muted" />}>
            {identity}
            {/* The visible name and email lead the button's name (WCAG 2.5.3); this says what it opens. */}
            <span className="sr-only">Account menu</span>
            <ChevronsUpDownIcon className="ml-auto size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" side={isMobile ? "bottom" : "right"} align="end" sideOffset={4}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">{identity}</div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {onAccount && (
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={onAccount}>
                  <UserCogIcon />
                  Account security
                </DropdownMenuItem>
              </DropdownMenuGroup>
            )}
            {onAccount && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={onSignOut}>
              <LogOutIcon />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
