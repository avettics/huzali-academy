import type { Locator, Page } from "@playwright/test";

import { APPLICATION_REFERENCE, CHECKOUT_URL, TOKEN } from "./support/api";
import { expect, restoreFromBackForwardCache, test } from "./support/test";

const CHECK = "applications/current/payment/check";

async function openApplication(page: Page) {
  await page.goto(`/apply/application#t=${TOKEN}`);
  await expect(page.getByText(APPLICATION_REFERENCE)).toBeVisible();
}

/* Moves the page's clock on until something shows, letting answers arrive. */
async function passTimeUntil(page: Page, shown: Locator) {
  await expect
    .poll(
      async () => {
        await page.clock.runFor(5000);
        return shown.isVisible();
      },
      { intervals: [100], timeout: 40_000 },
    )
    .toBe(true);
}

test("paying opens the checkout, and coming back allows paying again", async ({
  page,
}) => {
  await openApplication(page);
  await page.getByRole("button", { name: /^Pay KES/ }).click();
  await expect(page).toHaveURL(CHECKOUT_URL);

  await page.goBack();
  await expect(page.getByRole("button", { name: /^Pay KES/ })).toBeEnabled();
});

test("a page restored as it was left doesn't stay busy", async ({
  page,
  context,
}) => {
  // 204 leaves the browser on the page, as it is when it gets restored.
  await context.route(CHECKOUT_URL, (route) => route.fulfill({ status: 204 }));
  await openApplication(page);
  await page.getByRole("button", { name: /^Pay KES/ }).click();
  await expect(
    page.getByRole("button", { name: "Opening checkout…" }),
  ).toBeDisabled();

  await restoreFromBackForwardCache(page);
  await expect(page.getByRole("button", { name: /^Pay KES/ })).toBeEnabled();
});

test("a refused payment says why and can be tried again", async ({
  page,
  api,
}) => {
  api.state.checkout = false;
  await openApplication(page);
  await page.getByRole("button", { name: /^Pay KES/ }).click();
  await expect(page.getByText("Online payment is unavailable.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay KES/ })).toBeEnabled();
});

test("confirmation carries on after failed checks", async ({ page, api }) => {
  api.state.payment.state = "processing";
  api.state.failedChecks = 2;
  api.state.confirmedAs = "paid";
  await page.clock.install();
  await openApplication(page);
  await expect(page.getByText("Confirming your payment…")).toBeVisible();

  await passTimeUntil(page, page.getByText(/received\. Thank you/));
  expect(api.submissions(CHECK)).toHaveLength(3);
});

test("a slow confirmation stops asking and offers to check again", async ({
  page,
  api,
}) => {
  api.state.payment.state = "processing";
  await page.clock.install();
  await openApplication(page);

  const checkAgain = page.getByRole("button", { name: "Check again" });
  await passTimeUntil(page, checkAgain);
  await page.clock.runFor(60_000);
  expect(api.submissions(CHECK)).toHaveLength(8);

  api.state.confirmedAs = "paid";
  await checkAgain.click();
  await expect(page.getByText(/received\. Thank you/)).toBeVisible();
});

test("each payment state says what it means", async ({ page, api }) => {
  for (const [payment, text] of [
    [{ state: "paid", canPay: false }, /received\. Thank you/],
    [{ state: "review", canPay: false }, /needs checking/],
    [{ state: "unsuccessful", canPay: true }, /didn’t go through/],
    [
      { state: "unpaid", canPay: false, unavailable: true },
      "Online payment is unavailable. Please try again later.",
    ],
  ] as const) {
    api.state.payment = { unavailable: false, dueAt: null, ...payment };
    // A fresh load each time: only the fragment would change otherwise.
    await page.goto("about:blank");
    await openApplication(page);
    await expect(page.getByText(text)).toBeVisible();
  }
});
