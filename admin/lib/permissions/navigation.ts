import {
  BadgeCheckIcon,
  BookOpenIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarRangeIcon,
  ClipboardListIcon,
  ContactIcon,
  GraduationCapIcon,
  InboxIcon,
  LayoutDashboardIcon,
  ScissorsIcon,
  ScrollTextIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  UserCogIcon,
  UsersIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";

import { hasPermission, type AdminIdentity, type Permission } from "./permissions";

/*
 * The administration navigation, one section per Huzali business plus the
 * platform: Overview (every business at a glance), Academy, Beauty (coming
 * soon) and Platform. Within the Academy, modules follow the work: the
 * overview, admissions, students, programmes and intakes, the money
 * (Finance), the website's enquiries, then the setup intakes depend on
 * (Setup). Finance and Setup are collapsible groups.
 *
 * A page appears only when it is `ready` (implemented) AND the current
 * administrator holds one of its permissions. A module marked `unavailable`
 * is a planned area shown for orientation only: it has no route, no link
 * and no tab stop (Beauty, until it is built).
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
  /* Planned, not built: shown greyed out, never a link. */
  unavailable?: boolean;
};

export type NavSection = {
  title?: string;
  /* Where the section's breadcrumb leads, if anywhere. */
  href?: string;
  /* One label for the whole section, e.g. "Coming soon". */
  badge?: string;
  modules: NavModule[];
};

const comingSoon = (title: string, icon: LucideIcon): NavModule => ({ title, icon, unavailable: true });

export const NAVIGATION: NavSection[] = [
  {
    modules: [{ title: "Overview", icon: LayoutDashboardIcon, href: "/", ready: true }],
  },
  {
    title: "Academy",
    href: "/academy",
    modules: [
      { title: "Overview", icon: GraduationCapIcon, href: "/academy", ready: true },
      {
        title: "Admissions",
        icon: ClipboardListIcon,
        href: "/academy/admissions",
        permission: "academy.applications.read",
        ready: true,
      },
      {
        title: "Students",
        icon: UsersIcon,
        href: "/academy/students",
        permission: "academy.enrollments.manage",
        ready: true,
      },
      {
        title: "Programmes",
        icon: BookOpenIcon,
        href: "/academy/programmes",
        permission: "academy.programmes.manage",
        ready: true,
      },
      {
        title: "Intakes",
        icon: CalendarRangeIcon,
        href: "/academy/intakes",
        // Reading intakes needs intakes.manage (the API's rule); publishing is an action on the page.
        permission: "academy.intakes.manage",
        ready: true,
      },
      {
        title: "Finance",
        icon: WalletIcon,
        pages: [
          {
            // Registration and tuition fees paid by applicants and students.
            title: "Registration payments",
            href: "/academy/finance/payments",
            permission: "academy.payments.manage",
            ready: true,
          },
          {
            // Contributions from the website's Support page (not student fees).
            title: "Support payments",
            href: "/academy/finance/support",
            permission: "platform.support.manage",
            ready: true,
          },
        ],
      },
      {
        // Partnership requests and contact messages from the Academy website.
        title: "Enquiries",
        icon: InboxIcon,
        href: "/academy/enquiries",
        permission: "platform.enquiries.manage",
        ready: true,
      },
      {
        title: "Setup",
        icon: SlidersHorizontalIcon,
        pages: [
          { title: "Locations", href: "/academy/locations", permission: "academy.locations.manage", ready: true },
          { title: "Editions", href: "/academy/editions", permission: "academy.editions.manage", ready: true },
        ],
      },
    ],
  },
  {
    title: "Beauty",
    href: "/beauty",
    badge: "Coming soon",
    modules: [
      { title: "Overview", icon: SparklesIcon, href: "/beauty", ready: true },
      comingSoon("Bookings", CalendarCheckIcon),
      comingSoon("Services", ScissorsIcon),
      comingSoon("Professionals", BadgeCheckIcon),
      comingSoon("Customers", ContactIcon),
      comingSoon("Schedule", CalendarClockIcon),
      comingSoon("Finance", WalletIcon),
      comingSoon("Enquiries", InboxIcon),
    ],
  },
  {
    title: "Platform",
    modules: [
      {
        // Administrators and their permissions (roles live here too).
        title: "Users",
        icon: UserCogIcon,
        href: "/platform/users",
        permission: "platform.users.manage",
        ready: true,
      },
      {
        title: "Audit log",
        icon: ScrollTextIcon,
        href: "/platform/audit",
        permission: "platform.audit.read",
        ready: true,
      },
      {
        title: "Settings",
        icon: SettingsIcon,
        href: "/platform/settings",
        permission: "platform.settings.manage",
        ready: true,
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
        if (navModule.unavailable) return [navModule];
        if (!hasPermission(identity, navModule.permission)) return [];
        if (navModule.href) return navModule.ready ? [navModule] : [];
        const pages = (navModule.pages ?? []).filter((p) => p.ready && hasPermission(identity, p.permission));
        return pages.length ? [{ ...navModule, pages }] : [];
      }),
    }))
    .filter((section) => section.modules.length > 0);
}

export type Crumb = { title: string; href?: string };

type Match = { href: string; crumbs: Crumb[] };

/* Every navigation link that contains the path, with the crumbs leading to it. */
function matches(path: string, sections: NavSection[]): Match[] {
  const within = (href: string) => path === href || (href !== "/" && path.startsWith(`${href}/`));
  const found: Match[] = [];
  for (const section of sections) {
    const head: Crumb[] = section.title
      ? [{ title: section.title, href: section.href && section.href !== path ? section.href : undefined }]
      : [];
    for (const navModule of section.modules) {
      if (navModule.href && within(navModule.href)) {
        found.push({ href: navModule.href, crumbs: [...head, { title: navModule.title, href: navModule.href }] });
      }
      for (const page of navModule.pages ?? []) {
        if (within(page.href)) {
          found.push({
            href: page.href,
            crumbs: [...head, { title: navModule.title }, { title: page.title, href: page.href }],
          });
        }
      }
    }
  }
  return found;
}

/* The closest link: the longest href wins, so /academy/admissions is Admissions, not the Academy overview. */
function closest(pathname: string, sections: NavSection[]): Match | undefined {
  const path = pathname.replace(/\/+$/, "") || "/";
  return matches(path, sections).reduce<Match | undefined>(
    (best, match) => (!best || match.href.length > best.href.length ? match : best),
    undefined,
  );
}

/*
 * Breadcrumbs for a path, from the navigation: the section, then the module
 * and page, e.g. Academy › Finance › Support payments, or [Overview].
 */
export function breadcrumbsFor(pathname: string, sections: NavSection[] = NAVIGATION): Crumb[] {
  return closest(pathname, sections)?.crumbs ?? [];
}

/* The navigation href that is current for a path (its closest link), if any. */
export function activeHrefFor(pathname: string, sections: NavSection[] = NAVIGATION): string | undefined {
  return closest(pathname, sections)?.href;
}
