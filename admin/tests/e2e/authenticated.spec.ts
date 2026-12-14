import { expect, test } from "@playwright/test";

/*
 * Live sign-in against the Clerk DEVELOPMENT instance and a running API.
 * Skipped unless all of these are set (never production credentials):
 *   E2E_BASE_URL            the admin app, e.g. http://localhost:3001
 *   E2E_CLERK_EMAIL         a test administrator in the development instance
 *   E2E_CLERK_PASSWORD
 * Run: npx playwright test --project authenticated
 */
const email = process.env.E2E_CLERK_EMAIL;
const password = process.env.E2E_CLERK_PASSWORD;

test.skip(
  !email || !password || !process.env.E2E_BASE_URL,
  "needs Clerk development credentials (E2E_CLERK_EMAIL/PASSWORD) and E2E_BASE_URL",
);

test("an administrator signs in, sees the dashboard and signs out", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel(/email/i).fill(email!);
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByLabel(/password/i).fill(password!);
  await page.getByRole("button", { name: /continue/i }).click();
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
});
