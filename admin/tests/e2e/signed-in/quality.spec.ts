import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect, heading, open, SCREENS, test } from "./fixtures";

/*
 * Accessibility, themes, widths and keyboard use. The automated scan finds
 * only part of what WCAG 2.2 AA asks for; passing it is not a claim of
 * conformance.
 */
async function scan(page: Page, what: string) {
  // Colours are judged once a dialog has finished fading in (a spinner never finishes, so it is left out).
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  // Soft: one run reports every screen's problems.
  expect
    .soft(
      violations.map((v) => `${what}: ${v.id} ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3)}`),
      what,
    )
    .toEqual([]);
}

for (const theme of ["light", "dark"] as const) {
  test(`every screen passes the accessibility scan in the ${theme} theme`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    for (const screen of SCREENS) {
      await open(page, screen);
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
      await scan(page, `${screen.path} (${theme})`);
    }
  });

  test(`dialogs and menus pass the accessibility scan in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await open(page, SCREENS[3]);
    await page.getByRole("button", { name: "Accept" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await scan(page, "decision dialog");
    await open(page, SCREENS[16]);
    await page.getByRole("button", { name: "Invite administrator" }).click();
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
    await scan(page, "invitation form with errors");
    await open(page, SCREENS[8]);
    await page.getByRole("button", { name: "Suspend" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await scan(page, "confirmation");
  });
}

test("no screen scrolls sideways, from a small phone to a wide desktop", async ({ page }) => {
  test.setTimeout(120_000);
  for (const screen of SCREENS) {
    await open(page, screen);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      const extra = () =>
        page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await expect.poll(extra, `${screen.path} at ${width}px`).toBeLessThanOrEqual(0);
    }
  }
});

test("on a phone the menu opens as a sheet, navigates and closes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, SCREENS[1]);
  await page.getByRole("button", { name: "Toggle Sidebar" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await scan(page, "menu on a phone");
  await sheet.getByRole("link", { name: "Admissions", exact: true }).click();
  await expect(heading(page, "Admissions")).toBeVisible();
  await expect(sheet).toHaveCount(0);
});

test("a dialog on a phone fits the screen and can be completed", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, SCREENS[16]);
  await page.getByRole("button", { name: "Invite administrator" }).click();
  const box = (await page.getByRole("dialog").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y + box.height).toBeLessThanOrEqual(640);
  const send = page.getByRole("button", { name: "Send invitation" });
  await send.scrollIntoViewIfNeeded();
  await expect(send).toBeInViewport();
});

test("the theme is chosen from the menu and remembered", async ({ page }) => {
  await open(page, SCREENS[1]);
  await page.getByRole("button", { name: "Change theme" }).click();
  await page
    .getByRole("menuitemradio", { name: "Dark" })
    .or(page.getByRole("menuitem", { name: "Dark" }))
    .click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.evaluate(() => localStorage.removeItem("theme"));
});

test("keyboard: skip the menu, open a dialog, stay inside it, and come back", async ({ page, browserName }) => {
  // Safari's Tab moves between fields only, unless its "highlight each item" setting is on; Option+Tab always does.
  const tab = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await open(page, SCREENS[3]);
  await page.keyboard.press(tab);
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();

  const accept = page.getByRole("button", { name: "Accept", exact: true });
  await accept.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Accept application" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press(tab);
    await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(accept).toBeFocused();
});

test("keyboard: tabs and menus follow the arrow keys", async ({ page }) => {
  await open(page, SCREENS[2]);
  await page.getByRole("tab", { name: "All" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "New" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/status=new/);

  const bell = page.getByRole("button", { name: /^Notifications/ });
  await bell.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();
});

test("addresses from before the current layout still work", async ({ page }) => {
  await page.goto("/admissions/applications?status=new");
  await expect(page).toHaveURL(/\/academy\/admissions\?status=new$/);
  await expect(page.getByRole("tab", { name: "New" })).toHaveAttribute("aria-selected", "true");
  await page.goto("/academy/no-such-page");
  await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
});
