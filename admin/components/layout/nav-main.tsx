"use client";

import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { isActivePath, type NavModule, type NavSection } from "@/lib/permissions/navigation";

/* Active items use the brand colour for text and icon; hover stays neutral. */
const activeBrand = "data-active:text-sidebar-primary data-active:[&_svg]:text-sidebar-primary";

/*
 * sidebar-07's collapsible navigation, driven by the permission-filtered
 * navigation config. One change from the block: in the collapsed icon
 * rail, a module's pages open in a menu beside the icon (in the block they
 * are unreachable until the sidebar is expanded again).
 */
export function NavMain({ sections }: { sections: NavSection[] }) {
  const pathname = usePathname();
  return (
    <>
      {sections.map((section, index) => (
        <SidebarGroup key={section.title ?? index}>
          {section.title && <SidebarGroupLabel>{section.title}</SidebarGroupLabel>}
          <SidebarMenu>
            {section.modules.map((module) => (
              <NavModuleItem key={module.title} module={module} pathname={pathname} />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </>
  );
}

function NavModuleItem({ module, pathname }: { module: NavModule; pathname: string }) {
  const { state, isMobile } = useSidebar();
  const router = useRouter();
  const Icon = module.icon;

  if (module.href) {
    const active = isActivePath(pathname, module.href);
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={module.title}
          isActive={active}
          className={activeBrand}
          render={<Link href={module.href} aria-current={active ? "page" : undefined} />}
        >
          <Icon />
          <span>{module.title}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  const pages = module.pages ?? [];
  const containsActive = pages.some((page) => isActivePath(pathname, page.href));

  if (state === "collapsed" && !isMobile) {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<SidebarMenuButton tooltip={module.title} isActive={containsActive} className={activeBrand} />}
          >
            <Icon />
            <span>{module.title}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={8} className="min-w-48">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{module.title}</DropdownMenuLabel>
              {pages.map((page) => (
                <DropdownMenuItem key={page.href} onClick={() => router.push(page.href)}>
                  {page.title}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  }

  return <ExpandableModule navModule={module} icon={Icon} containsActive={containsActive} pathname={pathname} />;
}

/*
 * A module that expands to its pages. Every module starts open, so all
 * pages are visible at a glance; the administrator may collapse one, and
 * it opens itself again when one of its pages becomes current.
 */
function ExpandableModule({
  navModule: module,
  icon: Icon,
  containsActive,
  pathname,
}: {
  navModule: NavModule;
  icon: NavModule["icon"];
  containsActive: boolean;
  pathname: string;
}) {
  const pages = module.pages ?? [];
  const [open, setOpen] = useState(true);
  const [wasActive, setWasActive] = useState(containsActive);
  if (containsActive !== wasActive) {
    setWasActive(containsActive);
    if (containsActive) setOpen(true);
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="group/collapsible" render={<SidebarMenuItem />}>
      <CollapsibleTrigger render={<SidebarMenuButton tooltip={module.title} />}>
        <Icon />
        <span>{module.title}</span>
        <ChevronRightIcon className="ml-auto transition-transform duration-200 group-data-open/collapsible:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub>
          {pages.map((page) => {
            const active = isActivePath(pathname, page.href);
            return (
              <SidebarMenuSubItem key={page.href}>
                <SidebarMenuSubButton
                  isActive={active}
                  className={activeBrand}
                  render={<Link href={page.href} aria-current={active ? "page" : undefined} />}
                >
                  <span>{page.title}</span>
                </SidebarMenuSubButton>
              </SidebarMenuSubItem>
            );
          })}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}
