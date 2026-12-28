import type { BrowserContext, Route } from "@playwright/test";

import { answer, API_PREFIX, API_URL, initialState } from "./api";

/*
 * The simulated API as the browser sees it, separate for every test. Tests
 * change `state` to choose what it says next and read `sent` to see what
 * the page submitted.
 */
export class BrowserApi {
  state = initialState();
  sent: { path: string; body: Record<string, unknown> | null }[] = [];
  /* Answers wait for this, to look at loading states. */
  hold: Promise<void> | null = null;

  submissions(path: string) {
    return this.sent.filter((request) => request.path === path);
  }

  async install(context: BrowserContext) {
    await context.route(`${API_URL}/**`, (route) => this.handle(route));
  }

  private async handle(route: Route) {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace(API_PREFIX, "");
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST",
    };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (method === "POST")
      this.sent.push({ path, body: request.postDataJSON() });

    if (path.endsWith("/payment/check") && this.state.failedChecks > 0) {
      this.state.failedChecks -= 1;
      return route.abort("connectionreset");
    }
    await this.hold;
    const { status, body } = answer(
      this.state,
      method,
      path,
      request.headers().authorization,
    );
    await route.fulfill({ status, headers, json: body });
  }
}
