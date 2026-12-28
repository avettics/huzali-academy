import type { PublicIntake } from "@/lib/admissions";

import { CHECKOUT_URL } from "./support/api";
import { setServerAnswers } from "./support/api-server";
import { expect, test } from "./support/test";

/*
 * Loading, empty and failed states of what the site's server reads from the
 * API. These change the shared simulated API, so they run one at a time
 * after every other test (see playwright.config.ts).
 */
test.beforeEach(() => setServerAnswers());
test.afterAll(() => setServerAnswers());

test("intakes hold their place until the API answers", async ({ page }) => {
  await setServerAnswers({ hold: true });
  await page.goto("/admissions", { waitUntil: "commit" });
  await expect(page.locator("[data-slot=skeleton]").first()).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How to apply" }),
  ).toBeVisible();

  await setServerAnswers();
  await expect(
    page.getByRole("heading", { name: "January Intake" }),
  ).toBeVisible();
  await expect(page.locator("[data-slot=skeleton]")).toHaveCount(0);
});

for (const [path, loading, button] of [
  ["/contact", "Loading the form", "Send message"],
  ["/support", "Loading the contribution form", /^Contribute/],
] as const) {
  test(`${path} announces that its form is loading`, async ({ page }) => {
    await setServerAnswers({ hold: true });
    await page.goto(path, { waitUntil: "commit" });
    const status = page.getByRole("status", { name: loading });
    await expect(status).toBeVisible();

    await setServerAnswers();
    await expect(page.getByRole("button", { name: button })).toBeVisible();
    await expect(status).toHaveCount(0);
  });
}

test("pages stay useful while the API is down", async ({ page }) => {
  await setServerAnswers({ down: true });
  await page.goto("/admissions");
  await expect(page.getByText("Intakes couldn’t load")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How to apply" }),
  ).toBeVisible();

  await page.goto("/apply");
  await expect(page.getByText("Intakes couldn’t load")).toBeVisible();

  await page.goto("/contact");
  await expect(page.getByText("and we’ll get back to you")).toBeVisible();
});

test("contributions work even if the form's settings couldn't load", async ({
  page,
}) => {
  await setServerAnswers({ down: true });
  await page.goto("/support");
  await page.getByLabel("Full name").fill("Amina Test");
  await page.getByLabel("Email address").fill("amina@example.test");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /^Contribute/ }).click();
  await expect(page).toHaveURL(CHECKOUT_URL);
});

test("no intakes is said plainly, not shown as a failure", async ({ page }) => {
  await setServerAnswers({ intakes: [] });
  await page.goto("/admissions");
  await expect(page.getByText("No intake is open right now")).toBeVisible();
  await page.goto("/apply");
  await expect(page.getByText("Applications are closed")).toBeVisible();
});

test("a page that crashes keeps the site's frame and recovers", async ({
  page,
  pageErrors,
}) => {
  // An answer the page can't display makes it crash while rendering.
  await setServerAnswers({ intakes: [{ slug: "broken" } as PublicIntake] });
  await page.goto("/admissions");
  const title = page.getByRole("heading", { name: "Something went wrong" });
  await expect(title).toBeVisible();
  await expect(page.getByRole("banner")).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();

  await setServerAnswers();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { name: "January Intake" }),
  ).toBeVisible();
  await expect(title).toHaveCount(0);
  pageErrors.length = 0;
});
