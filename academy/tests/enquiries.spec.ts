import type { Page } from "@playwright/test";

import { expect, test } from "./support/test";

const forms = [
  { path: "/contact", button: "Send message" },
  {
    path: "/partnerships/become-a-partner",
    button: "Send partnership request",
  },
];

async function fillIn(page: Page, path: string) {
  await page.getByLabel("Full name").fill("Amina Test");
  await page.getByLabel("Email address").fill("amina@example.test");
  await page.locator("textarea").fill("A message that is long enough.");
  if (path !== "/contact") {
    await page.getByLabel("Organisation").fill("Test Organisation");
    await page.getByRole("combobox").click();
    await page.getByRole("option").first().click();
  }
  await page.getByRole("checkbox").check();
}

for (const { path, button } of forms) {
  test(`${path}: checked, retried and acknowledged`, async ({ page, api }) => {
    await page.goto(path);
    const submit = page.getByRole("button", { name: button });
    await submit.click();
    await expect(page.getByLabel("Full name")).toBeFocused();
    expect(api.sent).toEqual([]);

    await fillIn(page, path);
    api.state.refuse = {
      status: 429,
      code: "rate_limited",
      message: "Too many requests. Please wait.",
    };
    await submit.click();
    await expect(
      page.getByText("Too many requests. Please wait."),
    ).toBeVisible();

    api.state.refuse = null;
    await submit.dblclick();
    await expect(page.getByText(/we’ve received your/)).toBeVisible();
    // The form is gone, so the reader's place moves to the message.
    await expect(page.locator(":focus")).toContainText(/we’ve received your/);

    // Refused once, then sent once, as the same enquiry.
    const sent = api.submissions("enquiries");
    expect(sent).toHaveLength(2);
    expect(sent[1].body?.submissionKey).toBe(sent[0].body?.submissionKey);
  });
}

test("a second message is a new one", async ({ page, api }) => {
  await page.goto("/contact");
  const submit = page.getByRole("button", { name: "Send message" });
  await fillIn(page, "/contact");
  await submit.click();
  await expect(page.getByText(/we’ve received your/)).toBeVisible();

  await page
    .getByRole("link", { name: "Courses", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/courses$/);
  await page.goBack();
  await expect(submit).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveValue("");

  await fillIn(page, "/contact");
  await submit.click();
  await expect(page.getByText(/we’ve received your/)).toBeVisible();
  const [first, second] = api.submissions("enquiries");
  expect(second.body?.submissionKey).not.toBe(first.body?.submissionKey);
});

test("the form works in browsers without AbortSignal.any", async ({ page }) => {
  // Chrome before 116 and Safari before 17.4, which the site supports.
  await page.addInitScript(() => {
    delete (AbortSignal as { any?: unknown }).any;
  });
  await page.goto("/contact");
  expect(await page.evaluate(() => "any" in AbortSignal)).toBe(false);
  await fillIn(page, "/contact");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(/we’ve received your/)).toBeVisible();
});
