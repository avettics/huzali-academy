import { expect, test, type Page } from "@playwright/test";

/*
 * Live sign-in against the Clerk DEVELOPMENT instance and a running API
 * (playwright.live.config.ts):
 *   E2E_CLERK_*      an active test administrator
 *   E2E_LIMITED_*    a test account whose administrator record is suspended
 *   E2E_NOACCESS_*   a test account that is not an administrator
 * Run: npm run test:e2e:live
 */
const account = (name: "CLERK" | "LIMITED" | "NOACCESS") => ({
  email: process.env[`E2E_${name}_EMAIL`],
  password: process.env[`E2E_${name}_PASSWORD`],
});

async function signIn(page: Page, { email, password }: ReturnType<typeof account>) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel(/email/i).fill(email!);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(password!);
  // Never asked for on a device Clerk already knows.
  const codeSent = page
    .waitForResponse((response) => /\/prepare_\w+_factor/.test(response.url()) && response.ok())
    .catch(() => null);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // A new browser is a new device to Clerk, which then asks for an email code.
  // Development test addresses (…+clerk_test@…) accept Clerk's fixed test code.
  const code = page.getByRole("textbox", { name: "Enter verification code" });
  const trusted = await code
    .waitFor({ timeout: 10_000 })
    .then(() => false)
    .catch(() => true);
  if (!trusted) {
    await codeSent; // The code is refused until Clerk has sent it.
    await code.click();
    await page.keyboard.type("424242"); // Clerk submits once all six digits are in.
  }
}

test("an administrator signs in, sees the dashboard and every list, and signs out", async ({ page }) => {
  test.setTimeout(150_000);
  const admin = account("CLERK");
  await signIn(page, admin);
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Overview", exact: true }).first()).toBeVisible();
  await page.goto("/academy/admissions");
  await expect(page.getByRole("heading", { name: "Admissions", level: 1 })).toBeVisible({ timeout: 20_000 });
  // Every list, read only: the real API accepts the filters and paging it is sent.
  for (const [path, title] of [
    ["/academy/admissions?status=new&size=50", "Admissions"],
    ["/academy/students?status=all", "Students"],
    ["/academy/programmes", "Programmes"],
    ["/academy/intakes", "Intakes"],
    ["/academy/finance/payments", "Registration payments"],
    ["/academy/finance/support", "Support payments"],
    ["/academy/enquiries?status=closed", "Enquiries"],
    ["/academy/locations", "Locations"],
    ["/academy/editions", "Editions"],
    ["/platform/users", "Users"],
    ["/platform/audit", "Audit log"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible({ timeout: 20_000 });
    const table = page.getByRole("table").first();
    await expect(table).toBeVisible();
    await expect(table).not.toHaveAttribute("aria-busy", "true", { timeout: 20_000 });
    await expect(page.getByText(/couldn’t be loaded|You don’t have access/)).toHaveCount(0);
  }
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
    await signIn(page, user);
    await expect(page.getByRole("heading", { name: "You don’t have access" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("isn’t an active Huzali administrator")).toBeVisible();
    // No admin data or navigation is shown, even when a page is opened directly.
    await page.goto("/academy/admissions");
    await expect(page.getByRole("heading", { name: "You don’t have access" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("link", { name: "Overview", exact: true })).toHaveCount(0);
  });
}
