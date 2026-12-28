import type { Page } from "@playwright/test";

import { APPLICATION_REFERENCE, TOKEN } from "./support/api";
import { expect, test } from "./support/test";

const FORM = "/apply?intake=january";

function submit(page: Page) {
  return page.getByRole("button", { name: "Proceed to Payment" });
}

async function fillIn(page: Page, fullName = "Amina Test") {
  await page.getByRole("radio", { name: "Makeup Artistry" }).click();
  await page.getByLabel("Full name").fill(fullName);
  await page.getByLabel("Phone number").fill("0712 345 678");
  await page.getByLabel("Email address").fill("amina@example.test");
  await page.getByRole("checkbox").check();
}

test("an empty application names every missing detail and sends nothing", async ({
  page,
  api,
}) => {
  await page.goto(FORM);
  await submit(page).click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(
    5,
  );
  await expect(
    page.getByRole("radio", { name: "Makeup Artistry" }),
  ).toBeFocused();
  expect(api.sent).toEqual([]);
});

test("the API's refusals are shown and the application can be corrected", async ({
  page,
  api,
}) => {
  await page.goto(FORM);
  await fillIn(page);

  api.state.refuse = {
    status: 422,
    code: "validation_failed",
    message: "Check the form.",
    issues: [{ path: "email", message: "Check this email address." }],
  };
  await submit(page).click();
  await expect(page.getByText("Check this email address.")).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeFocused();

  api.state.refuse = {
    status: 409,
    code: "conflict",
    message: "Applications have closed.",
  };
  await submit(page).click();
  await expect(page.getByText("Applications have closed.")).toBeVisible();

  api.state.refuse = null;
  await submit(page).click();
  await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();
});

test("a double click sends one application", async ({ page, api }) => {
  await page.goto(FORM);
  await fillIn(page);
  await submit(page).dblclick();
  await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();
  expect(api.submissions("applications")).toHaveLength(1);
});

test("sending the same details again after a failure reuses the submission", async ({
  page,
  api,
}) => {
  await page.goto(FORM);
  await fillIn(page);
  api.state.down = true;
  await submit(page).click();
  await expect(page.getByText("Down.")).toBeVisible();
  api.state.down = false;
  await submit(page).click();
  await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();

  const [first, second] = api.submissions("applications");
  expect(first.body?.submissionKey).toBeTruthy();
  expect(second.body?.submissionKey).toBe(first.body?.submissionKey);
});

test("a second person can apply from the same browser", async ({
  page,
  api,
}) => {
  await page.goto(FORM);
  await fillIn(page);
  await submit(page).click();
  await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();

  await page.goBack();
  await expect(submit(page)).toBeEnabled();
  await expect(page.getByLabel("Full name")).toHaveValue("");
  await expect(page.getByLabel("Email address")).toHaveValue("");
  await expect(page.getByRole("checkbox")).not.toBeChecked();

  await fillIn(page, "Second Person");
  await submit(page).click();
  await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();

  const [first, second] = api.submissions("applications");
  expect(second.body?.fullName).toBe("Second Person");
  expect(second.body?.submissionKey).not.toBe(first.body?.submissionKey);
});

test("only open intakes can be applied to", async ({ page }) => {
  for (const [slug, heading] of [
    ["march", /Applications open on\s1\sFebruary\s2027/],
    ["weekend", "Applications full"],
    ["october", "Applications closed"],
    ["unknown", /isn’t available/],
  ] as const) {
    await page.goto(`/apply?intake=${slug}`);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.locator("form")).toHaveCount(0);
  }
});

test.describe("an application's private page", () => {
  test("opens from its link and keeps the token out of the address", async ({
    page,
  }) => {
    await page.goto(`/apply/application#t=${TOKEN}`);
    await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();
    expect(page.url()).not.toContain(TOKEN);

    await page.reload();
    await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();
  });

  test("shows nothing without a token, or with the wrong one", async ({
    page,
  }) => {
    await page.goto("/apply/application");
    await expect(page.getByText(/device you applied from/)).toBeVisible();

    await page.goto(`/apply/application#t=${"B".repeat(43)}`);
    await expect(page.getByText("This link has expired.")).toBeVisible();
    await expect(page.getByText(APPLICATION_REFERENCE)).toHaveCount(0);
  });

  test("forgets an expired token", async ({ page, api }) => {
    await page.goto(`/apply/application#t=${TOKEN}`);
    await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();
    api.state.accessExpired = true;
    await page.reload();
    await expect(page.getByText("This link has expired.")).toBeVisible();
    await page.reload();
    await expect(page.getByText(/device you applied from/)).toBeVisible();
  });

  test("still works when the browser refuses session storage", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("Refused", "QuotaExceededError");
      };
    });
    await page.goto(FORM);
    await fillIn(page);
    await submit(page).click();
    await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();
  });
});
