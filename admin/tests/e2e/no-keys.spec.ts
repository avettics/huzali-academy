import { expect, test } from "@playwright/test";

const SHOTS = process.env.E2E_SCREENSHOT_DIR;

test.describe("without Clerk keys", () => {
  for (const path of ["/", "/sign-in", "/sign-up"]) {
    test(`${path} shows "Sign-in isn't available" and no administration content`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBeLessThan(500);
      await expect(page.getByText("Sign-in isn’t available")).toBeVisible();
      await expect(page.getByText(/hasn’t been configured/)).toBeVisible();
      await expect(page.locator('[data-slot="sidebar"]')).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Overview", exact: true })).toHaveCount(0);
      await expect(page.getByText(/Welcome,/)).toHaveCount(0);
    });
  }

  test("loads no Clerk script and contacts no Clerk host", async ({ page }) => {
    const hosts = new Set<string>();
    page.on("request", (request) => hosts.add(new URL(request.url()).host));
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect([...hosts].filter((h) => /clerk/i.test(h))).toEqual([]);
    expect([...hosts]).toEqual(["localhost:3101"]);
  });

  test("sends security headers and asks not to be indexed", async ({ page }) => {
    const response = await page.goto("/sign-in");
    const headers = response!.headers();
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(headers["x-powered-by"]).toBeUndefined();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("unknown pages show a plain not-found page", async ({ page }) => {
    const response = await page.goto("/this-page-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("Page not found")).toBeVisible();
    await expect(page.locator('[data-slot="sidebar"]')).toHaveCount(0);
  });

  test("screenshots of the real app's not-configured page (light, dark, mobile)", async ({ page, browser }) => {
    test.skip(!SHOTS, "set E2E_SCREENSHOT_DIR to save screenshots");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/sign-in");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${SHOTS}/30-app-sign-in-not-configured-light.png` });
    const dark = await browser.newContext({ colorScheme: "dark", viewport: { width: 1280, height: 800 } });
    const darkPage = await dark.newPage();
    await darkPage.goto("http://localhost:3101/sign-in");
    await darkPage.evaluate(() => document.fonts.ready);
    await expect(darkPage.locator("html")).toHaveClass(/dark/);
    await darkPage.screenshot({ path: `${SHOTS}/31-app-sign-in-not-configured-dark.png` });
    await dark.close();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${SHOTS}/32-app-not-configured-mobile.png` });
  });
});
