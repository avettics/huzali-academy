import { expect, test } from "./support/test";
import { publicPages } from "./support/pages";

/* What the server sends: statuses, search engine rules and link targets. */

test("every public page answers, with its own address and title", async ({
  request,
}) => {
  const titles = new Set<string>();
  for (const path of publicPages) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    expect(new URL(canonical!).pathname, path).toBe(path);
    titles.add(html.match(/<title>([^<]+)</)![1]);
  }
  expect(titles.size).toBe(publicPages.length);
});

test("unknown addresses are 404, and the old one redirects", async ({
  request,
}) => {
  for (const path of ["/no-such-page", "/courses/no-such-course"])
    expect((await request.get(path)).status(), path).toBe(404);
  const moved = await request.get("/student-life", { maxRedirects: 0 });
  expect(moved.status()).toBe(308);
  expect(moved.headers().location).toBe("/gallery");
});

test("private and unfinished pages stay out of search", async ({ request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  for (const path of ["/apply/application", "/awards"]) {
    const html = await (await request.get(path)).text();
    expect(html, path).toMatch(/<meta name="robots" content="noindex/);
    expect(sitemap, path).not.toContain(`${path}<`);
  }
  // Crawlers must be able to read that `noindex`.
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).not.toMatch(/Disallow: \S/);
  expect(robots).toContain("/sitemap.xml");
});

test("every page in the sitemap exists and may be indexed", async ({
  request,
}) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]+)</g)].map(
    (match) => new URL(match[1]).pathname,
  );
  expect(paths.length).toBeGreaterThan(10);
  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).not.toMatch(/content="noindex/);
  }
});

test("internal links lead somewhere", async ({ request }) => {
  const links = new Set<string>();
  for (const path of publicPages) {
    const html = await (await request.get(path)).text();
    for (const [, href] of html.matchAll(/<a [^>]*href="(\/[^"#]*)/g))
      links.add(href.replaceAll("&amp;", "&"));
  }
  for (const href of links)
    expect((await request.get(href)).status(), href).toBe(200);
});
