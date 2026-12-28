import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from "@playwright/test";

import { CHECKOUT_URL } from "./api";
import { BrowserApi } from "./browser-api";

type Fixtures = {
  api: BrowserApi;
  /* Uncaught errors in the page; a test that expects one empties this. */
  pageErrors: string[];
};

/*
 * Every test gets the simulated API and checkout page. Any other address
 * outside this site is blocked and fails the test, as does an error the
 * page didn't handle.
 */
export const test = base.extend<Fixtures>({
  api: [
    async ({ context, baseURL, browserName }, provide) => {
      const outside: string[] = [];
      await context.route(
        (url) => url.origin !== baseURL && url.protocol.startsWith("http"),
        (route) => {
          outside.push(route.request().url());
          return route.abort();
        },
      );
      if (browserName === "webkit") await allowPlainHttp(context, baseURL!);
      await context.route(CHECKOUT_URL, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: "<title>Checkout</title><h1>Checkout</h1>",
        }),
      );
      const api = new BrowserApi();
      await api.install(context);
      await provide(api);
      // Requests still under way when a test ends are of no interest.
      await context.unrouteAll({ behavior: "ignoreErrors" });
      expect(outside, "requests outside the site").toEqual([]);
    },
    { auto: true },
  ],
  pageErrors: [
    async ({ page }, provide) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await provide(errors);
      expect(errors, "uncaught page errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/*
 * The site's security policy moves every request to https. Browsers exempt
 * localhost from that, except WebKit, which then finds no https server
 * here. For WebKit only, that one rule is taken out; the rest still applies.
 */
async function allowPlainHttp(context: BrowserContext, baseURL: string) {
  // Pages only: their addresses have no file extension and no query from Next.js.
  const isPage = (url: URL) =>
    url.origin === baseURL &&
    !/\.\w+$/.test(url.pathname) &&
    !url.searchParams.has("_rsc");
  await context.route(isPage, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const headers = response.headers();
    const policy = headers["content-security-policy"] ?? "";
    headers["content-security-policy"] = policy.replace(
      /;\s*upgrade-insecure-requests/,
      "",
    );
    return route.fulfill({ response, headers });
  });
}

/*
 * What a browser announces when Back shows a page exactly as it was left
 * (its back/forward cache). Test browsers don't keep that cache, so the
 * event is sent by hand.
 */
export function restoreFromBackForwardCache(page: Page) {
  return page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
}
