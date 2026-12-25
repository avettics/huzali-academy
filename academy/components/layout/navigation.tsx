export type NavigationItem = {
  label: string;
  href: string;
  /** One-line summary, shown in the desktop Academy dropdown. */
  description?: string;
  /**
   * Sub-pages, shown as a dropdown (desktop) or an expandable group
   * (mobile). The first is the section's own overview page.
   */
  children?: NavigationItem[];
};

export type NavigationGroup = {
  title: string;
  items: NavigationItem[];
};

/*
 * Single source of truth for Huzali Academy's public destinations. Home has
 * no navigation item: the Huzali Academy logo is the route back to "/".
 */
const routes = {
  academy: { label: "The Academy", href: "/academy" },
  courses: { label: "Courses", href: "/courses" },
  admissions: { label: "Admissions", href: "/admissions" },
  gallery: { label: "Gallery", href: "/gallery" },
  partnerships: { label: "Partnerships", href: "/partnerships" },
  contact: { label: "Contact", href: "/contact" },
  apply: { label: "Apply Now", href: "/admissions" },
  support: { label: "Support the Academy", href: "/support" },
  awards: { label: "Our Awards", href: "/awards" },
} satisfies Record<string, NavigationItem>;

export const ourStoryHref = "/academy/our-story";

/* The Academy's pages, shown as its dropdown (desktop) and group (mobile). */
const academyPages: NavigationItem[] = [
  {
    label: "Overview",
    href: routes.academy.href,
    description: "Discover Huzali Academy.",
  },
  {
    label: "Our Story",
    href: ourStoryHref,
    description: "Our beginnings, founders and journey.",
  },
  {
    label: "Our Team",
    href: "/academy/our-team",
    description: "Meet the people behind Huzali Academy.",
  },
  {
    label: routes.awards.label,
    href: routes.awards.href,
    description: "Recognition of the Academy’s work.",
  },
];

/* Header navigation (desktop and mobile), in display order. */
export const mainNavigation: NavigationItem[] = [
  { ...routes.academy, children: academyPages },
  routes.courses,
  routes.admissions,
  routes.gallery,
  routes.partnerships,
  routes.contact,
];

export const navigationAction = routes.apply;

/*
 * Support the Academy, shown before Apply Now only while the API reports
 * that support contributions are being taken. The Support Payments feature
 * (its /support page and availability check) is on its own branch; until
 * the branches are combined the header passes `support={false}`, so no link
 * to a page that doesn't exist here is ever rendered.
 */
export const supportAction = routes.support;

export const footerNavigation: NavigationGroup[] = [
  {
    title: "Academy",
    items: [routes.courses, routes.admissions],
  },
  {
    title: "Huzali",
    items: [routes.academy, routes.awards, routes.partnerships],
  },
];

export type SocialLink = {
  label: "Instagram" | "TikTok" | "Facebook";
  /**
   * Verified profile URL. Leave undefined until the owner confirms it; the
   * footer then shows the platform's icon without a link (never a `#`
   * placeholder).
   */
  href?: string;
};

/*
 * Huzali's social platforms. No verified profile URLs exist yet: add each
 * confirmed URL as `href`.
 */
export const socialNavigation: SocialLink[] = [
  { label: "Instagram" },
  { label: "TikTok" },
  { label: "Facebook" },
];

/** Whether `href` is the current page or one of its sub-pages. */
export function isCurrentHref(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/*
 * Whether a section's sub-page is the current page. A section's overview
 * shares the section's own href, so it matches that page exactly (it is
 * not current on its sibling sub-pages).
 */
export function isCurrentChildHref(
  pathname: string,
  parent: NavigationItem,
  href: string,
) {
  return href === parent.href
    ? pathname === href
    : isCurrentHref(pathname, href);
}
