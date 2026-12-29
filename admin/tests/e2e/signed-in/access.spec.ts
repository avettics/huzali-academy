import { account, Api, expect, heading, menu, open, SCREENS, sessionId, signIn, test } from "./fixtures";
import { ALL_PERMISSIONS } from "../stub/data";

/* Who may see what. Sign-in, sessions and sign-out are Clerk's own; the API's answers are the stand-in's. */

test("signing in returns to the page asked for; signing out removes it; the next person sees nothing of the last", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto("/academy/admissions");
  await signIn(page, account("CLERK"));
  await expect(page).toHaveURL(/\/academy\/admissions$/);
  await expect(page.getByRole("link", { name: "Applicant 47" })).toBeVisible({ timeout: 30_000 });
  const first = await sessionId(context);
  const otherTab = await context.newPage();
  await otherTab.goto("/academy/admissions");
  await expect(otherTab.getByRole("link", { name: "Applicant 47" })).toBeVisible({ timeout: 30_000 });
  await page.bringToFront();

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/, { timeout: 20_000 });
  // Not even hidden in the document, here or in the other tab.
  await expect(page.getByText("Applicant 47")).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in/, { timeout: 20_000 });
  await expect(page.getByText("Applicant 47")).toHaveCount(0);
  await otherTab.bringToFront();
  await expect(otherTab).toHaveURL(/\/sign-in/, { timeout: 20_000 });
  await expect(otherTab.getByText("Applicant 47")).toHaveCount(0);
  await otherTab.close();

  // Another account in the same browser: its own session, permissions and records.
  await page.goto("/academy/admissions");
  await signIn(page, account("LIMITED"));
  await expect(page.getByRole("link", { name: "Applicant 47" })).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("load");
  const second = await sessionId(context);
  expect(second).not.toBe(first);
  await new Api(second).use({ permissions: ["platform.enquiries.manage"] });
  await page.reload();
  await expect(page.getByRole("heading", { name: "You don’t have access" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Applicant 47")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Enquiries", exact: true })).toBeVisible();
  await context.close();
});

test("the sign-in page never loads the dashboard ahead: the redirect would be reused after signing in", async ({
  browser,
}) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const ahead: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.headers()["next-router-prefetch"] && !pathname.startsWith("/sign-in")) ahead.push(pathname);
  });
  await page.goto("/sign-in");
  await expect(page.getByLabel(/email/i)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Huzali Admin" }).hover();
  await page.waitForTimeout(1_000);
  expect(ahead).toEqual([]);
  await context.close();
});

test("a suspended administrator sees no dashboard, on any page", async ({ page, api }) => {
  await api.use({ access: "suspended" });
  for (const path of ["/", "/academy/admissions", "/platform/users"]) {
    await page.goto(path);
    await expect(heading(page, "You don’t have access")).toBeVisible();
    await expect(page.getByText("isn’t an active Huzali administrator")).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("a session the API doesn't accept is asked to sign in again", async ({ page, api }) => {
  await api.use({ access: "unverified" });
  await page.goto("/academy");
  await expect(heading(page, "Your session couldn’t be verified")).toBeVisible();
});

test("an unreachable API is reported, and Try again recovers", async ({ page, api }) => {
  await api.use({ faults: [{ path: "/v1/admin/me", status: 503 }] });
  await page.goto("/academy");
  const retry = page.getByRole("button", { name: /try again/i });
  await expect(retry).toBeVisible({ timeout: 20_000 });
  await api.use({ faults: [] });
  await retry.click();
  await expect(heading(page, "Academy overview")).toBeVisible({ timeout: 20_000 });
});

test("with one permission, the menu and pages show that area only, and nothing is requested that would be refused", async ({
  page,
  api,
}) => {
  await api.use({ permissions: ["academy.applications.read"] });
  await page.goto("/academy/admissions");
  await expect(page.getByRole("link", { name: "Applicant 47" })).toBeVisible();
  await expect(menu(page).getByRole("link")).toHaveText([
    /Huzali Admin/,
    "Overview",
    "Overview",
    "Admissions",
    "Overview",
  ]);

  await page.getByRole("link", { name: "Applicant 47" }).click();
  await expect(heading(page, "Applicant 47")).toBeVisible();
  await expect(page.getByText("Example Edition")).toBeVisible();
  // Reading applications doesn't allow deciding on them, or opening the intake.
  await expect(page.getByRole("button", { name: /Accept|Reject|Waitlist|Withdraw|Start review/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Example Intake" })).toHaveCount(0);

  for (const screen of SCREENS.filter((s) => s.permission && s.permission !== "academy.applications.read")) {
    await page.goto(screen.path);
    await expect(page.getByRole("heading", { name: "You don’t have access" }), screen.path).toBeVisible();
  }
  expect((await api.requests()).filter((request) => request.status === 403)).toEqual([]);
});

test("each permission on its own: its screens work without a single refused request", async ({ page, api }) => {
  test.setTimeout(150_000);
  for (const permission of ALL_PERMISSIONS) {
    await api.use({ permissions: [permission] });
    const screens = SCREENS.filter((screen) => screen.permission === permission);
    for (const screen of [SCREENS[1], ...screens]) {
      await page.goto(screen.path);
      await expect(heading(page, screen.title)).toBeVisible();
      if (screen.permission) await expect(page.locator("#main").getByText(screen.ready!).first()).toBeVisible();
    }
    await page.waitForLoadState("networkidle");
    expect(
      (await api.requests()).filter((request) => request.status === 403),
      permission,
    ).toEqual([]);
  }
});

test("a permission removed while someone is working takes effect at the next refused request", async ({
  page,
  api,
}) => {
  await open(page, SCREENS[2]);
  await expect(page.getByRole("link", { name: "Enquiries", exact: true })).toBeVisible();
  await api.use({ keep: true, permissions: ["platform.enquiries.manage"] });
  await page.getByRole("tab", { name: "Accepted" }).click();
  await expect(page.getByRole("heading", { name: "You don’t have access" })).toBeVisible();
  await expect(menu(page).getByRole("link", { name: "Admissions", exact: true })).toHaveCount(0);
  await expect(menu(page).getByRole("link", { name: "Enquiries", exact: true })).toBeVisible();
  await expect(page.getByText("Applicant 47")).toHaveCount(0);
});

test("pages with personal data are never stored by the browser or a proxy", async ({ page }) => {
  for (const path of ["/", "/academy/admissions"]) {
    const response = await page.goto(path);
    expect(response!.headers()["cache-control"]).toContain("no-store");
    expect(response!.headers()["x-robots-tag"]).toContain("noindex");
    expect(response!.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  }
});
