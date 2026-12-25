/*
 * Real shell components in real Chrome with FIXTURE data (see fixtures.tsx).
 * Not live authentication: Clerk and the API are replaced by fixtures.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import { ThemeProvider } from "next-themes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";

import { DashboardOverview } from "@/app/(dashboard)/dashboard-overview";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { visibleNavigation } from "@/lib/permissions/navigation";

import { FixtureShell, fixtureAudit, fixtureCatalogue, fixtureIdentity, fixtureOverview } from "./fixtures";

const nav = vi.hoisted(() => ({ pathname: "/", push: (href: string) => void href }));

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

function Dashboard({ theme = "light" as "light" | "dark", defaultOpen = true }) {
  return (
    <FixtureShell theme={theme} defaultOpen={defaultOpen}>
      <DashboardOverview />
    </FixtureShell>
  );
}

beforeEach(async () => {
  nav.pathname = "/";
  document.cookie = "sidebar_state=; max-age=0; path=/";
  await page.viewport(1440, 900);
});
afterEach(() => {
  document.documentElement.classList.remove("dark", "light");
  document.documentElement.style.removeProperty("color-scheme");
});

describe("desktop shell", () => {
  it("expanded, light: brand, grouped navigation and dashboard summary", async () => {
    render(<Dashboard />);
    await screen.findByText("Welcome, Fixture");
    await screen.findByText("New applications");
    expect(screen.getAllByText("Huzali Admin").length).toBeGreaterThan(0);
    const sidebar = within(document.querySelector('[data-slot="sidebar-content"]') as HTMLElement);
    expect(sidebar.getByText("Academy")).toBeTruthy();
    expect(sidebar.getByText("Platform")).toBeTruthy();
    expect(await screen.findByText("New applications")).toBeTruthy();
    expect(screen.getByText("Fixture Applicant")).toBeTruthy();
    expect(screen.getByText("Taking applications")).toBeTruthy();
    expect(screen.getByText("Active students")).toBeTruthy();
    expect(screen.getByText("Needs attention")).toBeTruthy();
    expect(screen.getByText("accepted applicant to enrol")).toBeTruthy();
    expect(screen.getByText("Fixture Partner")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Account menu" }).textContent).toContain("Fixture Administrator");
    await shot("01-desktop-expanded-light");
  });

  it("expanded, dark", async () => {
    render(<Dashboard theme="dark" />);
    await screen.findByText("New applications");
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));
    await shot("02-desktop-expanded-dark");
  });

  it("opens module groups to their pages, marks the current page, and folds a group on request", async () => {
    nav.pathname = "/admissions/applications";
    render(<Dashboard />);
    await screen.findByText("Welcome, Fixture");
    const sidebar = within(document.querySelector('[data-slot="sidebar-content"]') as HTMLElement);
    const current = sidebar.getByRole("link", { name: "Applications" });
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(current.hasAttribute("data-active")).toBe(true);
    // Every group starts open, top to bottom.
    expect(sidebar.getByRole("link", { name: "Programmes" })).toBeTruthy();
    const setup = screen.getByRole("button", { name: "Academy setup" });
    await userEvent.click(setup);
    await waitFor(() => expect(sidebar.queryByRole("link", { name: "Programmes" })).toBeNull());
    await userEvent.click(setup);
    expect(await sidebar.findByRole("link", { name: "Programmes" })).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "breadcrumb" })).getByText("Applications")).toBeTruthy();
    await shot("03-desktop-groups-expanded");
  });

  it("collapses to icons with Ctrl+B, keeps sub-pages reachable through a menu, and expands again", async () => {
    render(<Dashboard />);
    await screen.findByText("Welcome, Fixture");
    const sidebar = document.querySelector('[data-slot="sidebar"][data-state]')!;
    await userEvent.keyboard("{Control>}b{/Control}");
    await waitFor(() => expect(sidebar.getAttribute("data-state")).toBe("collapsed"));
    expect(document.cookie).toContain("sidebar_state=false");
    await shot("04-desktop-collapsed");

    await userEvent.click(screen.getByRole("button", { name: "Admissions" }));
    const item = await screen.findByRole("menuitem", { name: "Applications" });
    const pushed: string[] = [];
    nav.push = (href) => void pushed.push(href);
    await shot("05-desktop-collapsed-module-menu");
    await userEvent.click(item);
    expect(pushed).toEqual(["/admissions/applications"]);

    await userEvent.keyboard("{Control>}b{/Control}");
    await waitFor(() => expect(sidebar.getAttribute("data-state")).toBe("expanded"));
  });

  it("restores the collapsed state from the saved preference", async () => {
    render(<Dashboard defaultOpen={false} />);
    await screen.findByText("Welcome, Fixture");
    expect(document.querySelector('[data-slot="sidebar"][data-state]')!.getAttribute("data-state")).toBe("collapsed");
  });

  it("shows an administrator only the finished pages they may use (real navigation config)", async () => {
    render(
      <FixtureShell sections={visibleNavigation(fixtureIdentity)}>
        <DashboardOverview />
      </FixtureShell>,
    );
    await screen.findByText("Welcome, Fixture");
    const links = within(document.querySelector('[data-slot="sidebar-content"]') as HTMLElement).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual([
      "Dashboard",
      "Intakes",
      "Applications",
      "Enrollments",
      "Payments",
      "Audit log",
    ]);
    await shot("06-desktop-real-navigation-today");
  });
});

describe("keyboard and focus", () => {
  it("starts with a skip link, then reaches the sidebar with visible focus", async () => {
    render(<Dashboard />);
    await screen.findByText("Welcome, Fixture");
    await userEvent.tab();
    const skip = document.activeElement as HTMLElement;
    expect(skip.textContent).toBe("Skip to content");
    expect(skip.getBoundingClientRect().width).toBeGreaterThan(1);
    await userEvent.tab();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Huzali Admin home");
    await userEvent.tab();
    const dashboard = document.activeElement as HTMLElement;
    expect(dashboard.textContent).toBe("Dashboard");
    expect(getComputedStyle(dashboard).boxShadow).not.toBe("none");
    await shot("07-keyboard-focus");
  });

  it("opens the account menu from the keyboard and closes it with Escape", async () => {
    render(<Dashboard />);
    await screen.findByText("Welcome, Fixture");
    screen.getByRole("button", { name: "Account menu" }).focus();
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
    expect(within(sheet).getByRole("link", { name: "Dashboard" })).toBeTruthy();
    expect(within(sheet).getByText("Admissions")).toBeTruthy();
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
