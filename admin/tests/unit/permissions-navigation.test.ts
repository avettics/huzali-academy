import { LayoutDashboardIcon, ListIcon } from "lucide-react";
import { describe, expect, it } from "vitest";

import {
  activeHrefFor,
  breadcrumbsFor,
  NAVIGATION,
  visibleNavigation,
  type NavSection,
} from "@/lib/permissions/navigation";
import { hasPermission } from "@/lib/permissions/permissions";

import { fixtureIdentity } from "./fixtures";

const sections: NavSection[] = [
  { modules: [{ title: "Dashboard", icon: LayoutDashboardIcon, href: "/", ready: true }] },
  {
    title: "Academy",
    modules: [
      {
        title: "Admissions",
        icon: ListIcon,
        pages: [
          {
            title: "Applications",
            href: "/academy/admissions",
            permission: "academy.applications.read",
            ready: true,
          },
          {
            title: "Payments",
            href: "/admissions/payments",
            permission: "academy.payments.manage",
            ready: true,
          },
          {
            title: "Enrollments",
            href: "/academy/students",
            permission: "academy.enrollments.manage",
            ready: false,
          },
        ],
      },
      {
        title: "Academy setup",
        icon: ListIcon,
        pages: [
          {
            title: "Intakes",
            href: "/academy/intakes",
            permission: ["academy.intakes.manage", "academy.intakes.publish"],
            ready: true,
          },
        ],
      },
    ],
  },
  {
    title: "Platform",
    modules: [
      {
        title: "Administration",
        icon: ListIcon,
        pages: [{ title: "Audit log", href: "/platform/audit", permission: "platform.audit.read", ready: true }],
      },
    ],
  },
];

const titles = (result: NavSection[]) =>
  result.flatMap((s) => s.modules.flatMap((m) => (m.pages ? m.pages.map((p) => `${m.title}/${p.title}`) : [m.title])));

describe("hasPermission", () => {
  it("is false without an identity", () => {
    expect(hasPermission(null, undefined)).toBe(false);
  });
  it("allows any administrator when nothing is required", () => {
    expect(hasPermission(fixtureIdentity(), undefined)).toBe(true);
  });
  it("requires the permission", () => {
    expect(hasPermission(fixtureIdentity(["academy.applications.read"]), "academy.applications.read")).toBe(true);
    expect(hasPermission(fixtureIdentity(["academy.applications.read"]), "academy.applications.review")).toBe(false);
  });
  it("accepts any one of a list", () => {
    const id = fixtureIdentity(["academy.intakes.publish"]);
    expect(hasPermission(id, ["academy.intakes.manage", "academy.intakes.publish"])).toBe(true);
    expect(hasPermission(id, [])).toBe(false);
  });
});

describe("visibleNavigation", () => {
  it("shows nothing without an identity", () => {
    expect(visibleNavigation(null, sections)).toEqual([]);
  });

  it("shows only the dashboard to an administrator with no permissions", () => {
    expect(titles(visibleNavigation(fixtureIdentity(), sections))).toEqual(["Dashboard"]);
  });

  it("shows permitted, ready pages and drops empty modules and sections", () => {
    const result = visibleNavigation(fixtureIdentity(["academy.applications.read"]), sections);
    expect(titles(result)).toEqual(["Dashboard", "Admissions/Applications"]);
    expect(result.map((s) => s.title)).toEqual([undefined, "Academy"]);
  });

  it("never shows a page that is not ready, even with permission", () => {
    const result = visibleNavigation(fixtureIdentity(["academy.enrollments.manage"]), sections);
    expect(titles(result)).toEqual(["Dashboard"]);
  });

  it("accepts any of several permissions for a page", () => {
    expect(titles(visibleNavigation(fixtureIdentity(["academy.intakes.publish"]), sections))).toContain(
      "Academy setup/Intakes",
    );
  });

  it("shows the full navigation to an administrator holding everything", () => {
    const all = fixtureIdentity([
      "academy.applications.read",
      "academy.payments.manage",
      "academy.enrollments.manage",
      "academy.intakes.manage",
      "platform.audit.read",
    ]);
    expect(titles(visibleNavigation(all, sections))).toEqual([
      "Dashboard",
      "Admissions/Applications",
      "Admissions/Payments",
      "Academy setup/Intakes",
      "Administration/Audit log",
    ]);
  });

  it("exposes only finished pages; Beauty's planned areas are unavailable items, never links", () => {
    const everything = fixtureIdentity([
      "academy.locations.manage",
      "academy.programmes.manage",
      "academy.editions.manage",
      "academy.intakes.manage",
      "academy.intakes.publish",
      "academy.fees.manage",
      "academy.applications.read",
      "academy.applications.review",
      "academy.payments.manage",
      "academy.enrollments.manage",
      "platform.enquiries.manage",
      "platform.settings.manage",
      "platform.support.manage",
      "platform.audit.read",
      "platform.users.manage",
    ]);
    const visible = visibleNavigation(everything);
    expect(titles(visible)).toEqual([
      "Overview",
      "Overview",
      "Admissions",
      "Students",
      "Programmes",
      "Intakes",
      "Finance/Registration payments",
      "Finance/Support payments",
      "Enquiries",
      "Setup/Locations",
      "Setup/Editions",
      "Overview",
      "Bookings",
      "Services",
      "Professionals",
      "Customers",
      "Schedule",
      "Finance",
      "Enquiries",
      "Users",
      "Audit log",
      "Settings",
    ]);
    const beauty = visible.find((s) => s.title === "Beauty")!;
    expect(beauty.badge).toBe("Coming soon");
    expect(beauty.modules.filter((m) => m.href).map((m) => m.href)).toEqual(["/beauty"]);
    expect(beauty.modules.filter((m) => m.unavailable)).toHaveLength(7);
    expect(beauty.modules.every((m) => Boolean(m.unavailable) === !m.href)).toBe(true);
  });

  it("shows an administrator with no permissions only the overviews and Beauty's outline", () => {
    const visible = visibleNavigation(fixtureIdentity());
    expect(visible.map((s) => s.title)).toEqual([undefined, "Academy", "Beauty"]);
    expect(visible[1].modules.map((m) => m.title)).toEqual(["Overview"]);
  });

  it("keeps the sections Overview, Academy, Beauty and Platform, in working order", () => {
    const structure = NAVIGATION.flatMap((s) =>
      s.modules.map((m) => [m.title, ...(m.pages ?? []).map((p) => p.title)]),
    );
    expect(NAVIGATION.map((s) => s.title)).toEqual([undefined, "Academy", "Beauty", "Platform"]);
    expect(structure).toEqual([
      ["Overview"],
      ["Overview"],
      ["Admissions"],
      ["Students"],
      ["Programmes"],
      ["Intakes"],
      ["Finance", "Registration payments", "Support payments"],
      ["Enquiries"],
      ["Setup", "Locations", "Editions"],
      ["Overview"],
      ["Bookings"],
      ["Services"],
      ["Professionals"],
      ["Customers"],
      ["Schedule"],
      ["Finance"],
      ["Enquiries"],
      ["Users"],
      ["Audit log"],
      ["Settings"],
    ]);
  });
});

describe("breadcrumbs and active state", () => {
  it("derives breadcrumbs from the navigation, section first", () => {
    expect(breadcrumbsFor("/")).toEqual([{ title: "Overview", href: "/" }]);
    expect(breadcrumbsFor("/academy")).toEqual([
      { title: "Academy", href: undefined },
      { title: "Overview", href: "/academy" },
    ]);
    expect(breadcrumbsFor("/academy/admissions/abc/")).toEqual([
      { title: "Academy", href: "/academy" },
      { title: "Admissions", href: "/academy/admissions" },
    ]);
    expect(breadcrumbsFor("/academy/finance/support/xyz")).toEqual([
      { title: "Academy", href: "/academy" },
      { title: "Finance" },
      { title: "Support payments", href: "/academy/finance/support" },
    ]);
    expect(breadcrumbsFor("/platform/users")).toEqual([
      { title: "Platform", href: undefined },
      { title: "Users", href: "/platform/users" },
    ]);
    expect(breadcrumbsFor("/beauty")).toEqual([
      { title: "Beauty", href: undefined },
      { title: "Overview", href: "/beauty" },
    ]);
    expect(breadcrumbsFor("/unknown")).toEqual([]);
  });

  it("makes exactly one link current: the closest one", () => {
    expect(activeHrefFor("/")).toBe("/");
    expect(activeHrefFor("/academy")).toBe("/academy");
    expect(activeHrefFor("/academy/admissions/123")).toBe("/academy/admissions");
    expect(activeHrefFor("/academy/finance/support/abc")).toBe("/academy/finance/support");
    expect(activeHrefFor("/academy/locations")).toBe("/academy/locations");
    // An unknown Academy page falls back to the Academy overview, never to /.
    expect(activeHrefFor("/academy/admissions-archive")).toBe("/academy");
    expect(activeHrefFor("/unknown")).toBeUndefined();
  });
});
