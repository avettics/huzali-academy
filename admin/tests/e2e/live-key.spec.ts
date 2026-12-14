import { expect, test } from "@playwright/test";

test("production (pk_live_) keys are refused on localhost", async ({ page }) => {
  const hosts = new Set<string>();
  page.on("request", (request) => hosts.add(new URL(request.url()).host));
  for (const path of ["/", "/sign-in"]) {
    await page.goto(path);
    await expect(page.getByText(/production sign-in keys/)).toBeVisible();
    await expect(page.locator('[data-slot="sidebar"]')).toHaveCount(0);
  }
  expect([...hosts].filter((h) => /clerk/i.test(h))).toEqual([]);
});
