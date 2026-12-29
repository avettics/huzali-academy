import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";

import type { Permission } from "../../../lib/permissions/permissions";
import { API_URL } from "../../../playwright.signed-in.config";
import { id } from "../stub/data";

export { expect, id };

type Request = { method: string; path: string; query: string; status: number; body?: Record<string, unknown> };
type Setup = {
  permissions?: Permission[];
  access?: "active" | "suspended" | "unverified";
  applications?: number;
  faults?: {
    method?: string;
    path: string;
    exact?: boolean;
    status?: number;
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
    delayMs?: number;
    times?: number;
  }[];
  keep?: boolean;
};

/* The stand-in API, for one signed-in session. */
export class Api {
  constructor(private readonly sid: string) {}
  private async call(init?: RequestInit) {
    const response = await fetch(`${API_URL}/__stub/${this.sid}`, init);
    if (!response.ok) throw new Error(`The stand-in API answered ${response.status}.`);
    return ((await response.json()) as { data: Request[] }).data;
  }
  /* Fresh records, with these permissions and faults; `keep` changes only the settings given. */
  use(setup: Setup) {
    return this.call({ method: "PUT", body: JSON.stringify(setup) });
  }
  requests() {
    return this.call();
  }
  async changes() {
    return (await this.requests()).filter((request) => request.method !== "GET");
  }
}

export const account = (name: "CLERK" | "LIMITED") => ({
  email: process.env[`E2E_${name}_EMAIL`]!,
  password: process.env[`E2E_${name}_PASSWORD`]!,
});

/* Signs in through Clerk's own form, from whatever page sent us there. */
export async function signIn(page: Page, { email, password }: ReturnType<typeof account>) {
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel(/email/i).fill(email, { timeout: 30_000 });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Password", { exact: true }).fill(password);
  const codeSent = page.waitForResponse((response) => /\/prepare_\w+_factor/.test(response.url()) && response.ok());
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // A new browser is a new device to Clerk, which asks for an emailed code.
  // Development test addresses (…+clerk_test@…) accept Clerk's fixed code.
  // It is refused until Clerk has sent it.
  await codeSent;
  await page.getByRole("textbox", { name: "Enter verification code" }).click({ timeout: 20_000 });
  await page.keyboard.type("424242");
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"), { timeout: 30_000 });
}

/* The Clerk session a browser holds: its ID is in the session token. */
export async function sessionId(context: BrowserContext) {
  const token = (await context.cookies()).find((cookie) => cookie.name === "__session")?.value;
  if (!token) throw new Error("Not signed in.");
  return (JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as { sid: string }).sid;
}

export const test = base.extend<{ page: Page; api: Api }, { signedIn: { context: BrowserContext; sid: string } }>({
  signedIn: [
    async ({ browser }, provide, info) => {
      const context = await browser.newContext({ baseURL: info.project.use.baseURL, ignoreHTTPSErrors: true });
      const page = await context.newPage();
      await page.goto("/");
      await signIn(page, account("CLERK"));
      const sid = await sessionId(context);
      // Left open, it would keep refreshing in the background during the tests.
      await page.close();
      await provide({ context, sid });
      await context.close();
    },
    { scope: "worker", timeout: 120_000 },
  ],
  api: async ({ signedIn }, provide) => {
    const api = new Api(signedIn.sid);
    await api.use({});
    await provide(api);
  },
  // A new tab of the signed-in browser, at desktop size in the light theme.
  page: async ({ signedIn, api }, provide, info) => {
    void api;
    await signedIn.context.clearCookies({ name: "sidebar_state" });
    const page = await signedIn.context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      // Clerk's own files, cut off because a test moved to another page while they were loading.
      if (/ChunkLoadError[\s\S]*clerk\.accounts\.dev/.test(String(error))) return;
      errors.push(`${new URL(page.url()).pathname}: ${String(error)}`);
    });
    await page.setViewportSize({ width: 1280, height: 850 });
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await provide(page);
    if (info.status !== info.expectedStatus || errors.length) {
      // What was on screen (synthetic records only) and what the API had answered.
      await info.attach("screen", { body: await page.screenshot(), contentType: "image/png" });
      const requests = (await api.requests()).map((r) => `${r.status} ${r.method} ${r.path}`);
      const text = [page.url(), await page.locator("body").innerText(), ...requests].join("\n");
      await info.attach("page", { body: text, contentType: "text/plain" });
    }
    await page.close();
    expect(errors, "errors thrown in the page").toEqual([]);
  },
});

/* The side menu's links (the breadcrumb and the page can link to the same places). */
export const menu = (page: Page) => page.locator('[data-slot="sidebar"]');

export const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

/* Every screen, with something that shows it has finished loading. */
export const SCREENS: { path: string; title: RegExp; ready?: RegExp; permission?: Permission }[] = [
  { path: "/", title: /Welcome, Test/, ready: /Recent activity/ },
  { path: "/academy", title: /Academy overview/, ready: /Needs attention/ },
  { path: "/academy/admissions", title: /Admissions/, ready: /Applicant 47/, permission: "academy.applications.read" },
  {
    path: `/academy/admissions/${id(6, 46)}`,
    title: /Applicant 46/,
    ready: /Example Edition/,
    permission: "academy.applications.read",
  },
  { path: "/academy/students", title: /Students/, ready: /Student 1/, permission: "academy.enrollments.manage" },
  {
    path: "/academy/programmes",
    title: /Programmes/,
    ready: /Example Baking/,
    permission: "academy.programmes.manage",
  },
  {
    path: `/academy/programmes/${id(3, 1)}`,
    title: /Example Tailoring/,
    ready: /Introduction/,
    permission: "academy.programmes.manage",
  },
  { path: "/academy/intakes", title: /Intakes/, ready: /Example Intake/, permission: "academy.intakes.manage" },
  {
    path: `/academy/intakes/${id(4, 1)}`,
    title: /Example Intake/,
    ready: /Morning class/,
    permission: "academy.intakes.manage",
  },
  {
    path: "/academy/finance/payments",
    title: /Registration payments/,
    ready: /hz_test_0001/,
    permission: "academy.payments.manage",
  },
  {
    path: "/academy/finance/support",
    title: /Support payments/,
    ready: /Supporter 1/,
    permission: "platform.support.manage",
  },
  {
    path: `/academy/finance/support/${id(8, 201)}`,
    title: /Supporter 1/,
    ready: /No refunds/,
    permission: "platform.support.manage",
  },
  { path: "/academy/enquiries", title: /Enquiries/, ready: /Enquirer 1/, permission: "platform.enquiries.manage" },
  {
    path: `/academy/enquiries/${id(8, 101)}`,
    title: /Enquirer 1/,
    ready: /A synthetic message/,
    permission: "platform.enquiries.manage",
  },
  { path: "/academy/locations", title: /Locations/, ready: /Example Centre/, permission: "academy.locations.manage" },
  { path: "/academy/editions", title: /Editions/, ready: /Example Edition/, permission: "academy.editions.manage" },
  { path: "/platform/users", title: /Users/, ready: /Second Administrator/, permission: "platform.users.manage" },
  { path: "/platform/audit", title: /Audit log/, ready: /Payment received/, permission: "platform.audit.read" },
  {
    path: "/platform/settings",
    title: /Settings/,
    ready: /Time to pay the registration fee/,
    permission: "platform.settings.manage",
  },
  { path: "/beauty", title: /Huzali Beauty/, ready: /Coming soon/ },
];

export async function open(page: Page, screen: (typeof SCREENS)[number]) {
  await page.goto(screen.path);
  await expect(heading(page, screen.title)).toBeVisible();
  if (screen.ready) await expect(page.locator("#main").getByText(screen.ready).first()).toBeVisible();
}
