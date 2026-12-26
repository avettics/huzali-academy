import {
  ClipboardListIcon,
  GraduationCapIcon,
  HandHeartIcon,
  InboxIcon,
  LayoutDashboardIcon,
  ShieldCheckIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";

import { hasPermission, type AdminIdentity, type Permission } from "./permissions";

/*
 * The administration navigation, in sections: Academy, Finance, Website and
 * Administration (Beauty World later); modules expand to their pages. Top to
 * bottom it follows the order work is done in: set the Academy up
 * (locations, editions, programmes, then intakes, each needing the one
 * before), run admissions (applications, enrolments), follow the money
 * (payments of every kind), answer the website's enquiries, then platform
 * administration.
 *
 * A page appears only when it is `ready` (implemented) AND the current
 * administrator holds one of its permissions. Pages are listed here with
 * ready: false as they are planned, and switched on when they ship, so
 * nothing unfinished is ever exposed.
 */
export type NavPage = {
  title: string;
  href: string;
  /* Any one of these grants visibility. Omit for every administrator. */
  permission?: Permission | readonly Permission[];
  ready: boolean;
};

export type NavModule = {
  title: string;
  icon: LucideIcon;
  /* A navModule with an href is a single page; otherwise it expands to `pages`. */
  href?: string;
  permission?: Permission | readonly Permission[];
  ready?: boolean;
  pages?: NavPage[];
};

export type NavSection = { title?: string; modules: NavModule[] };

export const NAVIGATION: NavSection[] = [
  {
    modules: [{ title: "Dashboard", icon: LayoutDashboardIcon, href: "/", ready: true }],
  },
  {
    title: "Academy",
    modules: [
      {
        title: "Academy setup",
        icon: GraduationCapIcon,
        pages: [
          { title: "Locations", href: "/academy/locations", permission: "academy.locations.manage", ready: true },
          { title: "Editions", href: "/academy/editions", permission: "academy.editions.manage", ready: true },
          { title: "Programmes", href: "/academy/programmes", permission: "academy.programmes.manage", ready: true },
          {
            title: "Intakes",
            href: "/academy/intakes",
            // Reading intakes needs intakes.manage (the API's rule); publishing is an action on the page.
            permission: "academy.intakes.manage",
            ready: true,
          },
        ],
      },
      {
        title: "Admissions",
        icon: ClipboardListIcon,
        pages: [
          {
            title: "Applications",
            href: "/admissions/applications",
            permission: "academy.applications.read",
            ready: true,
          },
          {
            title: "Enrollments",
            href: "/admissions/enrollments",
            permission: "academy.enrollments.manage",
            ready: true,
          },
        ],
      },
    ],
  },
  {
    title: "Finance",
    modules: [
      {
        // Money for every purpose (registration, tuition, and more later), not only admissions.
        title: "Payments",
        icon: WalletIcon,
        href: "/finance/payments",
        permission: "academy.payments.manage",
        ready: true,
      },
      {
        // Contributions from the website's Support page (not student fees).
        title: "Support payments",
        icon: HandHeartIcon,
        href: "/finance/support",
        permission: "platform.support.manage",
        ready: true,
      },
    ],
  },
  {
    title: "Website",
    modules: [
      {
        // Partnership requests and contact messages from the Academy website.
        title: "Enquiries",
        icon: InboxIcon,
        href: "/website/enquiries",
        permission: "platform.enquiries.manage",
        ready: true,
      },
    ],
  },
  {
    title: "Administration",
    modules: [
      {
        title: "Platform",
        icon: ShieldCheckIcon,
        pages: [
          {
            title: "Administrators",
            href: "/administration/administrators",
            permission: "platform.users.manage",
            ready: true,
          },
          { title: "Settings", href: "/administration/settings", permission: "platform.settings.manage", ready: true },
          { title: "Audit log", href: "/administration/audit", permission: "platform.audit.read", ready: true },
        ],
      },
    ],
  },
];

/* The navigation this administrator may see: ready and permitted only; empty modules and sections dropped. */
export function visibleNavigation(
  identity: Pick<AdminIdentity, "permissions"> | null | undefined,
  sections: NavSection[] = NAVIGATION,
): NavSection[] {
  if (!identity) return [];
  return sections
    .map((section) => ({
      ...section,
      modules: section.modules.flatMap((navModule): NavModule[] => {
        if (!hasPermission(identity, navModule.permission)) return [];
        if (navModule.href) return navModule.ready ? [navModule] : [];
        const pages = (navModule.pages ?? []).filter((p) => p.ready && hasPermission(identity, p.permission));
        return pages.length ? [{ ...navModule, pages }] : [];
      }),
    }))
    .filter((section) => section.modules.length > 0);
}

export type Crumb = { title: string; href?: string };

/* Breadcrumbs for a path, from the navigation: [module, page] or [Dashboard]. */
export function breadcrumbsFor(pathname: string, sections: NavSection[] = NAVIGATION): Crumb[] {
  const path = pathname.replace(/\/+$/, "") || "/";
  for (const section of sections) {
    for (const navModule of section.modules) {
      if (navModule.href && navModule.href === path) return [{ title: navModule.title, href: navModule.href }];
      for (const page of navModule.pages ?? []) {
        if (path === page.href || path.startsWith(`${page.href}/`)) {
          return [{ title: navModule.title }, { title: page.title, href: page.href }];
        }
      }
    }
  }
  return [];
}

/* Whether a navigation href is the current page (or an ancestor of it). */
export function isActivePath(pathname: string, href: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
}
