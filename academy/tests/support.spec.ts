import type { Page } from "@playwright/test";

import { CHECKOUT_URL, CONTRIBUTION_REFERENCE } from "./support/api";
import { expect, restoreFromBackForwardCache, test } from "./support/test";

const PATH = "support/contributions";

function submit(page: Page) {
  return page.getByRole("button", { name: /^Contribute/ });
}

async function fillIn(page: Page) {
  await page.getByLabel("Full name").fill("Amina Test");
  await page.getByLabel("Email address").fill("amina@example.test");
  await page.getByRole("checkbox").check();
}

test("a chosen amount goes to the checkout, once", async ({ page, api }) => {
  await page.goto("/support");
  await page.getByRole("radio", { name: /1,000/ }).click();
  await expect(submit(page)).toHaveText(/Contribute KES\s1,000/);
  await fillIn(page);
  await submit(page).dblclick();
  await expect(page).toHaveURL(CHECKOUT_URL);
  expect(api.submissions(PATH)).toHaveLength(1);
  expect(api.submissions(PATH)[0].body?.amountMinor).toBe(100000);
});

test("another amount is checked before anything is sent", async ({
  page,
  api,
}) => {
  await page.goto("/support");
  await page.getByRole("radio", { name: "Other amount" }).click();
  const amount = page.getByLabel(/Your amount/);
  await expect(amount).toBeFocused();

  await amount.fill("2");
  await fillIn(page);
  await submit(page).click();
  await expect(page.getByText(/Enter an amount from/)).toBeVisible();
  await expect(amount).toBeFocused();
  expect(api.sent).toEqual([]);

  await amount.fill("750");
  await expect(submit(page)).toHaveText(/Contribute KES\s750/);
});

test("the API's field errors take the reader to the field", async ({
  page,
  api,
}) => {
  api.state.refuse = {
    status: 422,
    code: "validation_failed",
    message: "Check the form.",
    issues: [{ path: "email", message: "Check this email address." }],
  };
  await page.goto("/support");
  await fillIn(page);
  await submit(page).click();
  await expect(page.getByText("Check this email address.")).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeFocused();
});

test("back from the checkout, the form can be sent again", async ({
  page,
  context,
}) => {
  await context.route(CHECKOUT_URL, (route) => route.fulfill({ status: 204 }));
  await page.goto("/support");
  await fillIn(page);
  await submit(page).click();
  await expect(
    page.getByRole("button", { name: /Opening secure payment/ }),
  ).toBeDisabled();
  await restoreFromBackForwardCache(page);
  await expect(submit(page)).toBeEnabled();
});

for (const [status, text] of [
  ["succeeded", /Thank you for your support/],
  ["cancelled", /wasn’t completed/],
  ["failed", /didn’t go through/],
] as const) {
  test(`returning from a ${status} contribution says so`, async ({
    page,
    api,
  }) => {
    api.state.contribution = status;
    await page.goto(`/support?reference=${CONTRIBUTION_REFERENCE}`);
    await expect(page.getByText(text)).toBeVisible();
    expect(page.url()).not.toContain("reference");
  });
}
