import { TOKEN } from "./support/api";
import { expect, test } from "./support/test";

/* Loading and failure in the browser; the server's are in server-answers.spec.ts. */

test("an application announces that it is loading", async ({ page, api }) => {
  let release = () => {};
  api.hold = new Promise((resolve) => (release = resolve));
  await page.goto(`/apply/application#t=${TOKEN}`);
  const status = page.getByRole("status");
  await expect(status).toHaveText(/Loading your application/);
  release();
  await expect(page.getByText("Application received")).toBeVisible();
  await expect(status).toHaveCount(0);
});

test("an application that couldn't load can be tried again", async ({
  page,
  api,
}) => {
  api.state.down = true;
  await page.goto(`/apply/application#t=${TOKEN}`);
  await expect(page.getByText(/Couldn’t load your application/)).toBeVisible();
  api.state.down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Application received")).toBeVisible();
});

test("a crash in the site's own frame shows the last-resort page", async ({
  page,
  pageErrors,
}) => {
  // The theme code around every page asks this of the browser as it starts.
  await page.addInitScript(() => {
    const original = window.matchMedia;
    Object.assign(window, {
      matchMedia: () => {
        throw new Error("Refused by the test");
      },
      repair: () => Object.assign(window, { matchMedia: original }),
    });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Something went wrong" }),
  ).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(0);

  await page.evaluate(() =>
    (window as unknown as { repair: () => void }).repair(),
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("banner")).toBeVisible();
  pageErrors.length = 0;
});
