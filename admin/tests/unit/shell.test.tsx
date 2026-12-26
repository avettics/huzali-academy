import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { initialsOf } from "@/components/layout/nav-user";
import { ShellFrame } from "@/components/layout/shell-frame";
import { TooltipProvider } from "@/components/ui/tooltip";
import { visibleNavigation } from "@/lib/permissions/navigation";

import { fixtureIdentity } from "./fixtures";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "system", setTheme: vi.fn() }) }));

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    onchange: null,
  }),
});

describe("account initials", () => {
  it("uses first and last initials", () => {
    expect(initialsOf("Amina Wanjiru Otieno")).toBe("AO");
    expect(initialsOf("Amina")).toBe("AM");
    expect(initialsOf("  ")).toBe("?");
  });
});

describe("ShellFrame", () => {
  it("renders the brand, navigation, breadcrumbs, account and skip link without demo content", () => {
    const onSignOut = vi.fn();
    render(
      <TooltipProvider>
        <ShellFrame
          sections={visibleNavigation(fixtureIdentity())}
          user={{ name: "Fixture Administrator", email: "fixture.admin@example.test" }}
          onSignOut={onSignOut}
        >
          <p>content</p>
        </ShellFrame>
      </TooltipProvider>,
    );
    expect(screen.getAllByRole("link", { name: "Huzali Admin" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "Skip to content" }).getAttribute("href")).toBe("#main");
    const dashboard = screen.getAllByRole("link", { name: "Overview" })[0];
    expect(dashboard.getAttribute("href")).toBe("/");
    expect(dashboard.getAttribute("aria-current")).toBe("page");
    expect(within(screen.getByRole("navigation", { name: "breadcrumb" })).getByText("Overview")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Toggle Sidebar" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Change theme" })).toBeTruthy();
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(document.getElementById("main")?.textContent).toBe("content");
    const text = document.body.textContent ?? "";
    for (const demo of [
      "Acme",
      "shadcn",
      "Upgrade to Pro",
      "Billing",
      "Notifications",
      "Playground",
      "m@example.com",
    ]) {
      expect(text).not.toContain(demo);
    }
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("toggles the sidebar with Ctrl+B and remembers it in a cookie", () => {
    render(
      <TooltipProvider>
        <ShellFrame sections={[]} user={{ name: "A B", email: "a@example.test" }} onSignOut={vi.fn()}>
          <p>content</p>
        </ShellFrame>
      </TooltipProvider>,
    );
    const sidebar = document.querySelector('[data-slot="sidebar"][data-state]')!;
    expect(sidebar.getAttribute("data-state")).toBe("expanded");
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(sidebar.getAttribute("data-state")).toBe("collapsed");
    expect(document.cookie).toContain("sidebar_state=false");
  });
});
