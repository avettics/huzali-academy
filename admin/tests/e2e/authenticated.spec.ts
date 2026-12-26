import { expect, test, type Page } from "@playwright/test";

/*
 * Live sign-in against the Clerk DEVELOPMENT instance and a running API.
 * Each test is skipped unless its credentials are set (never production):
 *   E2E_BASE_URL            the admin app, e.g. http://localhost:3001
 *   E2E_CLERK_EMAIL         an active test administrator
 *   E2E_CLERK_PASSWORD
 *   E2E_LIMITED_EMAIL       a test account whose administrator record is suspended
 *   E2E_LIMITED_PASSWORD
 *   E2E_NOACCESS_EMAIL      a test account that is not an administrator
 *   E2E_NOACCESS_PASSWORD
 * Run: npx playwright test --project authenticated
 */
const account = (name: "CLERK" | "LIMITED" | "NOACCESS") => ({
  email: process.env[`E2E_${name}_EMAIL`],
  password: process.env[`E2E_${name}_PASSWORD`],
});

test.skip(!process.env.E2E_BASE_URL, "needs E2E_BASE_URL and Clerk development test accounts");

async function signIn(page: Page, { email, password }: ReturnType<typeof account>) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel(/email/i).fill(email!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // A new browser is a new device to Clerk, which then asks for an email code.
  // Development test addresses (…+clerk_test@…) accept Clerk's fixed test code.
  const code = page.getByRole("textbox", { name: "Enter verification code" });
  const trusted = await code
    .waitFor({ timeout: 10_000 })
    .then(() => false)
    .catch(() => true);
  if (!trusted) {
    await code.click();
    await page.keyboard.type("424242"); // Clerk submits once all six digits are in.
  }
}

test.setTimeout(60_000);

test("an administrator signs in, sees the dashboard and applications, and signs out", async ({ page }) => {
  const admin = account("CLERK");
  test.skip(!admin.email || !admin.password, "needs E2E_CLERK_EMAIL/PASSWORD");
  await signIn(page, admin);
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Overview", exact: true }).first()).toBeVisible();
  await page.goto("/academy/admissions");
  await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
});

for (const [name, label] of [
  ["LIMITED", "a suspended administrator"],
  ["NOACCESS", "someone who is not an administrator"],
] as const) {
  test(`${label} is signed in by Clerk but refused by the API`, async ({ page }) => {
    const user = account(name);
    test.skip(!user.email || !user.password, `needs E2E_${name}_EMAIL/PASSWORD`);
    await signIn(page, user);
    await expect(page.getByRole("heading", { name: "You don’t have access" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("isn’t an active Huzali administrator")).toBeVisible();
    // No admin data or navigation is shown, even when a page is opened directly.
    await page.goto("/academy/admissions");
    await expect(page.getByRole("heading", { name: "You don’t have access" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("link", { name: "Overview", exact: true })).toHaveCount(0);
  });
}
