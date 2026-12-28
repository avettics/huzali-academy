import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { expect, test } from "./support/test";
import { allViews, viewName } from "./support/pages";

/*
 * Automated WCAG 2.2 AA checks, which find only part of all accessibility
 * problems: keyboard use is tested in navigation.spec.ts and the forms'
 * own files, and screen readers need a person.
 */
async function violations(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
      "best-practice",
    ])
    .analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map((n) => n.target).join(", ")}`,
  );
}

// Sections fade in as they appear; measured mid-fade, colours look too faint.
test.use({ contextOptions: { reducedMotion: "reduce" } });

for (const theme of ["light", "dark"]) {
  test.describe(theme, () => {
    test.beforeEach(({ page }) =>
      page.addInitScript((value) => {
        localStorage.setItem("theme", value);
      }, theme),
    );

    for (const view of allViews) {
      test(viewName(view), async ({ page }) => {
        await page.goto(view);
        await expect(page.locator("[data-slot=skeleton]")).toHaveCount(0);
        await expect(page.locator("html")).toHaveClass(new RegExp(theme));
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        expect(await violations(page), "desktop").toEqual([]);
        await page.setViewportSize({ width: 390, height: 844 });
        expect(await violations(page), "phone").toEqual([]);
      });
    }

    test("forms showing errors", async ({ page }) => {
      for (const [path, button] of [
        ["/apply?intake=january", "Proceed to Payment"],
        ["/support", /^Contribute/],
        ["/contact", "Send message"],
      ] as const) {
        await page.goto(path);
        await page.getByRole("button", { name: button }).click();
        await expect(page.locator("[aria-invalid=true]")).not.toHaveCount(0);
        expect(await violations(page), path).toEqual([]);
      }
    });

    test("open mobile menu", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      await page.getByRole("button", { name: "Open navigation menu" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });
  });
}
