/*
 * Real shell components in real Chrome with FIXTURE data (see fixtures.tsx).
 * Not live authentication: Clerk and the API are replaced by fixtures.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import { ThemeProvider } from "next-themes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { AcademyOverview } from "@/app/(dashboard)/academy/academy-overview";
import { PlatformOverview } from "@/app/(dashboard)/platform-overview";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { visibleNavigation } from "@/lib/permissions/navigation";

import { FixtureShell, fixtureAudit, fixtureCatalogue, fixtureIdentity, fixtureOverview } from "./fixtures";

const nav = vi.hoisted(() => ({ pathname: "/academy", push: (href: string) => void href }));

vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: (href: string) => nav.push(href), refresh: () => undefined }),
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    __esModule: true,
    default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(
      function Link(props, ref) {
        return React.createElement("a", { ...props, ref, onClick: (e: React.MouseEvent) => e.preventDefault() });
      },
    ),
  };
});
vi.mock("@/providers/admin-providers", () => ({
  useAdminContext: () => ({
    identity: fixtureIdentity,
    signOut: async () => undefined,
    api: {
      GET: async (path: string) => ({
        data: {
          data:
            path === "/v1/admin/overview"
              ? fixtureOverview
              : path === "/v1/admin/audit"
                ? fixtureAudit
                : fixtureCatalogue,
        },
        response: new Response(null, { status: 200 }),
      }),
    },
  }),
}));

async function settle() {
  await document.fonts.ready;
  await new Promise((r) => setTimeout(r, 250));
}

async function shot(name: string) {
  await settle();
  await page.screenshot({ path: `__screenshots__/${name}.png` });
}

/* The Academy overview (the detailed dashboard) inside the shell. */
function Dashboard({ theme = "light" as "light" | "dark", defaultOpen = true }) {
  return (
    <FixtureShell theme={theme} defaultOpen={defaultOpen}>
      <AcademyOverview />
    </FixtureShell>
  );
}

const academyHeading = () => screen.findByRole("heading", { name: "Academy overview" });

beforeEach(async () => {
  nav.pathname = "/academy";
  document.cookie = "sidebar_state=; max-age=0; path=/";
  await page.viewport(1440, 900);
});
afterEach(() => {
  document.documentElement.classList.remove("dark", "light");
  document.documentElement.style.removeProperty("color-scheme");
});

describe("desktop shell", () => {
  it("expanded, light: brand, grouped navigation and the Academy overview", async () => {
    render(<Dashboard />);
    await academyHeading();
    await screen.findByText("New applications");
    expect(screen.getAllByText("Huzali Admin").length).toBeGreaterThan(0);
    const sidebar = within(document.querySelector('[data-slot="sidebar-content"]') as HTMLElement);
    expect(sidebar.getByText("Academy")).toBeTruthy();
    expect(sidebar.getByText("Platform")).toBeTruthy();
    expect(sidebar.getByText("Beauty")).toBeTruthy();
    expect(sidebar.getByText("Coming soon")).toBeTruthy();
    expect(await screen.findByText("New applications")).toBeTruthy();
    expect(screen.getByText("Fixture Applicant")).toBeTruthy();
    expect(screen.getByText("Taking applications")).toBeTruthy();
    expect(screen.getByText("Active students")).toBeTruthy();
    expect(screen.getByText("Needs attention")).toBeTruthy();
    expect(screen.getByText("accepted applicant to enrol")).toBeTruthy();
    expect(screen.getByText("Fixture Partner")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Account menu/ }).textContent).toContain("Fixture Administrator");
    await shot("01-desktop-expanded-light");
  });

  it("expanded, dark", async () => {
    render(<Dashboard theme="dark" />);
    await screen.findByText("New applications");
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));
    await shot("02-desktop-expanded-dark");
  });

  it("marks one current page, opens its group, and folds groups on request", async () => {
    nav.pathname = "/academy/finance/support";
    render(<Dashboard />);
    await academyHeading();
    const sidebar = within(document.querySelector('[data-slot="sidebar-content"]') as HTMLElement);
    const current = sidebar.getByRole("link", { name: "Support payments" });
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(current.hasAttribute("data-active")).toBe(true);
    // Only the closest link is current: the Academy overview is not lit on its sub-pages.
    expect(sidebar.getAllByRole("link", { name: "Overview" }).every((l) => !l.hasAttribute("aria-current"))).toBe(true);
    // Finance opened itself; Setup stays closed until asked.
    expect(sidebar.getByRole("link", { name: "Registration payments" })).toBeTruthy();
    expect(sidebar.queryByRole("link", { name: "Locations" })).toBeNull();
    const setup = screen.getByRole("button", { name: "Setup" });
    await userEvent.click(setup);
    expect(await sidebar.findByRole("link", { name: "Locations" })).toBeTruthy();
    expect(sidebar.getByRole("link", { name: "Editions" })).toBeTruthy();
    await shot("03-desktop-groups-expanded");
    await userEvent.click(setup);
    await waitFor(() => expect(sidebar.queryByRole("link", { name: "Locations" })).toBeNull());
    const crumbs = within(screen.getByRole("navigation", { name: "breadcrumb" }));
    expect(crumbs.getByText("Academy")).toBeTruthy();
    expect(crumbs.getByText("Finance")).toBeTruthy();
    expect(crumbs.getByText("Support payments")).toBeTruthy();
  });

  it("shows Beauty's planned areas as unavailable: no links, no tab stops, one Coming soon badge", async () => {
    render(<Dashboard />);
    await academyHeading();
    const content = document.querySelector('[data-slot="sidebar-content"]') as HTMLElement;
    const sidebar = within(content);
    expect(sidebar.getAllByText("Coming soon")).toHaveLength(1);
    for (const title of ["Bookings", "Services", "Professionals", "Customers", "Schedule"]) {
      const item = sidebar.getByText(title).closest('[data-sidebar="menu-button"]') as HTMLElement;
      expect(item.tagName).toBe("DIV");
      expect(item.getAttribute("aria-disabled")).toBe("true");
      expect(item.tabIndex).toBe(-1);
      expect(item.textContent).toContain("coming soon");
    }
    const beauty = sidebar.getAllByRole("link", { name: "Overview" }).find((l) => l.getAttribute("href") === "/beauty");
    expect(beauty).toBeTruthy();
    // Tabbing through the sidebar never lands on an unavailable item.
    const stops: string[] = [];
    content.querySelector<HTMLElement>("a,button")!.focus();
    for (let i = 0; i < 25 && content.contains(document.activeElement); i++) {
      stops.push(document.activeElement!.textContent ?? "");
      await userEvent.tab();
    }
    expect(stops.some((t) => /Bookings|Services|Professionals|Customers|Schedule/.test(t))).toBe(false);
  });

  it("collapses to icons with Ctrl+B, keeps sub-pages reachable through a menu, and expands again", async () => {
    render(<Dashboard />);
    await academyHeading();
    const sidebar = document.querySelector('[data-slot="sidebar"][data-state]')!;
    await userEvent.keyboard("{Control>}b{/Control}");
    await waitFor(() => expect(sidebar.getAttribute("data-state")).toBe("collapsed"));
    expect(document.cookie).toContain("sidebar_state=false");
    await shot("04-desktop-collapsed");
    // The brand keeps its accessible name when only the monogram shows.
    expect(screen.getAllByRole("link", { name: "Huzali Admin" }).length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole("button", { name: "Finance" }));
    const item = await screen.findByRole("menuitem", { name: "Registration payments" });
    const pushed: string[] = [];
    nav.push = (href) => void pushed.push(href);
    await shot("05-desktop-collapsed-module-menu");
    await userEvent.click(item);
    expect(pushed).toEqual(["/academy/finance/payments"]);

    await userEvent.keyboard("{Control>}b{/Control}");
    await waitFor(() => expect(sidebar.getAttribute("data-state")).toBe("expanded"));
  });

  it("restores the collapsed state from the saved preference", async () => {
    render(<Dashboard defaultOpen={false} />);
    await academyHeading();
    expect(document.querySelector('[data-slot="sidebar"][data-state]')!.getAttribute("data-state")).toBe("collapsed");
  });

  it("shows an administrator only the pages they may use (real navigation config)", async () => {
    render(
      <FixtureShell sections={visibleNavigation(fixtureIdentity)}>
        <AcademyOverview />
      </FixtureShell>,
    );
    await academyHeading();
    const sidebar = within(document.querySelector('[data-slot="sidebar-content"]') as HTMLElement);
    expect(sidebar.getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual([
      "/",
      "/academy",
      "/academy/admissions",
      "/academy/students",
      "/academy/intakes",
      "/beauty",
      "/platform/audit",
    ]);
    // Finance holds only Registration payments for this administrator (no Support payments permission).
    await userEvent.click(screen.getByRole("button", { name: "Finance" }));
    expect(await sidebar.findByRole("link", { name: "Registration payments" })).toBeTruthy();
    expect(sidebar.queryByRole("link", { name: "Support payments" })).toBeNull();
    expect(sidebar.queryByText("Setup")).toBeNull();
    expect(sidebar.queryByText("Users")).toBeNull();
    await shot("06-desktop-real-navigation-today");
  });

  it("platform overview: Academy summary, a way to the Academy overview, Beauty coming soon, recent activity", async () => {
    nav.pathname = "/";
    render(
      <FixtureShell>
        <PlatformOverview />
      </FixtureShell>,
    );
    await screen.findByText("Welcome, Fixture");
    expect(await screen.findByText("New applications")).toBeTruthy();
    expect(screen.getByText("Needs attention")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Academy overview/ }).getAttribute("href")).toBe("/academy");
    expect(screen.getByText("Huzali Beauty")).toBeTruthy();
    expect(screen.getByRole("link", { name: /About Beauty/ }).getAttribute("href")).toBe("/beauty");
    expect(await screen.findByText("Recent activity")).toBeTruthy();
    // Nothing invented: no Beauty figures, and no Academy detail sections on the platform page.
    expect(screen.queryByText("Fixture Partner")).toBeNull();
    await shot("14-platform-overview");
  });
});

describe("keyboard and focus", () => {
  it("starts with a skip link, then reaches the sidebar with visible focus", async () => {
    render(<Dashboard />);
    await academyHeading();
    await userEvent.tab();
    const skip = document.activeElement as HTMLElement;
    expect(skip.textContent).toBe("Skip to content");
    expect(skip.getBoundingClientRect().width).toBeGreaterThan(1);
    await userEvent.tab();
    expect((document.activeElement as HTMLElement).textContent).toBe("HHuzali Admin");
    expect(document.activeElement?.getAttribute("href")).toBe("/");
    await userEvent.tab();
    const dashboard = document.activeElement as HTMLElement;
    expect(dashboard.textContent).toBe("Overview");
    expect(getComputedStyle(dashboard).boxShadow).not.toBe("none");
    await shot("07-keyboard-focus");
  });

  it("opens the account menu from the keyboard and closes it with Escape", async () => {
    render(<Dashboard />);
    await academyHeading();
    screen.getByRole("button", { name: /Account menu/ }).focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("menuitem", { name: "Sign out" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Account security" })).toBeTruthy();
    expect(screen.queryByText(/Upgrade|Billing|Notifications/)).toBeNull();
    await shot("08-account-menu");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Sign out" })).toBeNull());
  });
});

describe("theme", () => {
  it("switches between light and dark from the header control", async () => {
    render(
      <ThemeProvider attribute="class" defaultTheme="light" storageKey="fixture-theme">
        <ThemeToggle />
      </ThemeProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Change theme" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Dark/ }));
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: "Change theme" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Light/ }));
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(false));
    localStorage.removeItem("fixture-theme");
  });
});

describe("responsive", () => {
  it("laptop (1280×800)", async () => {
    await page.viewport(1280, 800);
    render(<Dashboard />);
    await screen.findByText("New applications");
    await shot("09-laptop");
  });

  it("tablet (834×1112): sidebar stays available", async () => {
    await page.viewport(834, 1112);
    render(<Dashboard />);
    await screen.findByText("New applications");
    expect(document.querySelector('[data-slot="sidebar"][data-state]')).toBeTruthy();
    await shot("10-tablet");
  });

  it("mobile (390×844): navigation opens in a sheet and closes with Escape", async () => {
    await page.viewport(390, 844);
    render(<Dashboard />);
    await screen.findByText("New applications");
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    await shot("11-mobile");

    const trigger = screen
      .getAllByRole("button", { name: "Toggle Sidebar" })
      .find((b) => b.getBoundingClientRect().width > 0)!;
    await userEvent.click(trigger);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("link", { name: "Admissions" })).toBeTruthy();
    expect(within(sheet).getByText("Coming soon")).toBeTruthy();
    await shot("12-mobile-navigation-sheet");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("mobile dark", async () => {
    await page.viewport(390, 844);
    render(<Dashboard theme="dark" />);
    await screen.findByText("New applications");
    await shot("13-mobile-dark");
  });
});
