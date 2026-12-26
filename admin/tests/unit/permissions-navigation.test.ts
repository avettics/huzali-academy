import { LayoutDashboardIcon, ListIcon } from "lucide-react";
import { describe, expect, it } from "vitest";

import {
  breadcrumbsFor,
  isActivePath,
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
            href: "/admissions/applications",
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
            href: "/admissions/enrollments",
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
        pages: [{ title: "Audit log", href: "/administration/audit", permission: "platform.audit.read", ready: true }],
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

  it("exposes only finished pages: no unfinished module is reachable", () => {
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
      "platform.audit.read",
      "platform.users.manage",
    ]);
    expect(titles(visibleNavigation(everything))).toEqual([
      "Dashboard",
      "Academy setup/Locations",
      "Academy setup/Editions",
      "Academy setup/Programmes",
      "Academy setup/Intakes",
      "Admissions/Applications",
      "Admissions/Enrollments",
      "Payments",
      "Enquiries",
      "Platform/Administrators",
      "Platform/Settings",
      "Platform/Audit log",
    ]);
  });

  it("keeps the sections Academy, Finance, Website and Administration, in working order", () => {
    const structure = NAVIGATION.flatMap((s) =>
      s.modules.map((m) => [m.title, ...(m.pages ?? []).map((p) => p.title)]),
    );
    expect(NAVIGATION.map((s) => s.title)).toEqual([undefined, "Academy", "Finance", "Website", "Administration"]);
    expect(structure).toEqual([
      ["Dashboard"],
      ["Academy setup", "Locations", "Editions", "Programmes", "Intakes"],
      ["Admissions", "Applications", "Enrollments"],
      ["Payments"],
      ["Support payments"],
      ["Enquiries"],
      ["Platform", "Administrators", "Settings", "Audit log"],
    ]);
  });
});

describe("breadcrumbs and active state", () => {
  it("derives breadcrumbs from the navigation", () => {
    expect(breadcrumbsFor("/")).toEqual([{ title: "Dashboard", href: "/" }]);
    expect(breadcrumbsFor("/admissions/applications")).toEqual([
      { title: "Admissions" },
      { title: "Applications", href: "/admissions/applications" },
    ]);
    expect(breadcrumbsFor("/admissions/applications/abc/")).toEqual([
      { title: "Admissions" },
      { title: "Applications", href: "/admissions/applications" },
    ]);
    expect(breadcrumbsFor("/unknown")).toEqual([]);
  });

  it("marks the current page and its parents active, and the dashboard only at /", () => {
    expect(isActivePath("/", "/")).toBe(true);
    expect(isActivePath("/admissions/applications", "/")).toBe(false);
    expect(isActivePath("/admissions/applications/123", "/admissions/applications")).toBe(true);
    expect(isActivePath("/admissions/applications-archive", "/admissions/applications")).toBe(false);
  });
});
