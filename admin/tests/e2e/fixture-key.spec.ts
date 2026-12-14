import { expect, test } from "@playwright/test";

/*
 * Built with a development-format Clerk key for clerk.huzali.invalid, which
 * can never resolve. Shows that protected routes are refused by the proxy
 * before anything renders. This is not a live sign-in test.
 */
test.describe("with Clerk configured (fixture key, unreachable host)", () => {
  for (const path of ["/", "/admissions/applications", "/administration/administrators"]) {
    test(`${path} without a session is redirected and renders nothing protected`, async ({ request }) => {
      const response = await request.get(path, {
        maxRedirects: 0,
        headers: { accept: "text/html", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" },
      });
      expect([302, 303, 307, 308]).toContain(response.status());
      const location = response.headers()["location"] ?? "";
      expect(location).toMatch(/\/sign-in|clerk\.huzali\.invalid/);
      const body = await response.text();
      expect(body).not.toContain("Welcome,");
      expect(body).not.toContain('data-slot="sidebar"');
    });
  }

  test("API-style requests without a session are refused too", async ({ request }) => {
    const response = await request.get("/", { maxRedirects: 0, headers: { accept: "application/json" } });
    expect(response.status()).not.toBe(200);
  });

  test("the sign-in route is public (not redirected by the proxy)", async ({ request }) => {
    const response = await request.get("/sign-in", {
      maxRedirects: 0,
      headers: { accept: "text/html", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" },
    });
    // A development instance may first send the browser to Clerk's handshake endpoint;
    // it must never be redirected back to /sign-in itself.
    expect(response.headers()["location"] ?? "").not.toMatch(/^\/sign-in|localhost:3102\/sign-in/);
  });
});
