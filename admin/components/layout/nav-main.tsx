"use client";

import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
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
import { activeHrefFor, type NavModule, type NavSection } from "@/lib/permissions/navigation";

/* Active items use the brand colour for text and icon; hover stays neutral. */
const activeBrand = "data-active:text-sidebar-primary data-active:[&_svg]:text-sidebar-primary";

/*
 * sidebar-07's collapsible navigation, driven by the permission-filtered
 * navigation config. Changes from the block: in the collapsed icon rail, a
 * module's pages open in a menu beside the icon (in the block they are
 * unreachable until the sidebar is expanded again); a section may carry one
 * badge ("Coming soon"); and planned modules are shown greyed out, as plain
 * text with no link or tab stop. Exactly one item is current: the closest
 * link to the page (so the Academy overview is not lit on every Academy page).
 */
export function NavMain({ sections, onNavigate }: { sections: NavSection[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  const activeHref = activeHrefFor(pathname, sections);
  return (
    <>
      {sections.map((section, index) => (
        <SidebarGroup key={section.title ?? index}>
          {section.title && (
            <SidebarGroupLabel className="gap-2">
              {section.title}
              {section.badge && (
                <Badge variant="secondary" className="h-4.5 px-1.5 text-[0.6875rem]">
                  {section.badge}
                </Badge>
              )}
            </SidebarGroupLabel>
          )}
          <SidebarMenu>
            {section.modules.map((module) => (
              <NavModuleItem key={module.title} module={module} activeHref={activeHref} onNavigate={onNavigate} />
            ))}
          </SidebarMenu>
        </SidebarGroup>
      ))}
    </>
  );
}

function NavModuleItem({
  module,
  activeHref,
  onNavigate,
}: {
  module: NavModule;
  activeHref: string | undefined;
  onNavigate?: () => void;
}) {
  const { state, isMobile } = useSidebar();
  const router = useRouter();
  const Icon = module.icon;

  if (module.unavailable) {
    // Not a link and not focusable: planned areas are shown for orientation only.
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          render={<div />}
          aria-disabled="true"
          className="cursor-default"
          title={`${module.title}: coming soon`}
        >
          <Icon aria-hidden="true" />
          <span>
            {module.title}
            <span className="sr-only">, coming soon</span>
          </span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  if (module.href) {
    const active = module.href === activeHref;
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={module.title}
          isActive={active}
          className={activeBrand}
          render={<Link href={module.href} onClick={onNavigate} aria-current={active ? "page" : undefined} />}
        >
          <Icon />
          <span>{module.title}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  const pages = module.pages ?? [];
  const containsActive = pages.some((page) => page.href === activeHref);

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

  return (
    <ExpandableModule
      navModule={module}
      icon={Icon}
      containsActive={containsActive}
      activeHref={activeHref}
      onNavigate={onNavigate}
    />
  );
}

/*
 * A collapsible group of pages (Finance, Setup). It starts closed unless one
 * of its pages is current, and opens itself whenever one becomes current;
 * the administrator may open or close it at any time.
 */
function ExpandableModule({
  navModule: module,
  icon: Icon,
  containsActive,
  activeHref,
  onNavigate,
}: {
  navModule: NavModule;
  icon: NavModule["icon"];
  containsActive: boolean;
  activeHref: string | undefined;
  onNavigate?: () => void;
}) {
  const pages = module.pages ?? [];
  const [open, setOpen] = useState(containsActive);
  const [wasActive, setWasActive] = useState(containsActive);
  if (containsActive !== wasActive) {
    setWasActive(containsActive);
    if (containsActive) setOpen(true);
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="group/collapsible" render={<SidebarMenuItem />}>
      <CollapsibleTrigger
        render={<SidebarMenuButton tooltip={module.title} isActive={containsActive && !open} className={activeBrand} />}
      >
        <Icon />
        <span>{module.title}</span>
        <ChevronRightIcon className="ml-auto transition-transform duration-200 group-data-open/collapsible:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <SidebarMenuSub>
          {pages.map((page) => {
            const active = page.href === activeHref;
            return (
              <SidebarMenuSubItem key={page.href}>
                <SidebarMenuSubButton
                  isActive={active}
                  className={activeBrand}
                  render={<Link href={page.href} onClick={onNavigate} aria-current={active ? "page" : undefined} />}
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
