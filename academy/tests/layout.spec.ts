import { expect, test } from "./support/test";
import { allViews, viewName } from "./support/pages";

/* Small, standard and large phones, tablet, laptop, desktop, large desktop. */
const widths = [320, 390, 430, 768, 1024, 1440, 1920];

for (const view of allViews) {
  test(`${viewName(view)} fits every screen size`, async ({ page }) => {
    await page.goto(view);
    await expect(page.locator("[data-slot=skeleton]")).toHaveCount(0);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      const problems = await page.evaluate(() => {
        const found: string[] = [];
        const { scrollWidth, clientWidth } = document.documentElement;
        if (scrollWidth > clientWidth)
          found.push(`scrolls sideways by ${scrollWidth - clientWidth}px`);
        const content = "h1, h2, h3, p, img, a, button, input, textarea";
        for (const element of document.querySelectorAll(
          `main :is(${content})`,
        )) {
          // Some photos are zoomed inside a frame that crops them.
          const shown = element.matches("img")
            ? (element.closest(".overflow-hidden, [data-motion=image]") ??
              element)
            : element;
          const box = shown.getBoundingClientRect();
          // Decoration may run off the edge; content may not.
          if (!box.width || element.closest("[aria-hidden=true]")) continue;
          if (box.right > clientWidth + 1 || box.left < -1)
            found.push(`cut off: ${element.outerHTML.slice(0, 100)}`);
        }
        return found;
      });
      expect(problems, `${width}px wide`).toEqual([]);
    }
  });
}

test("the hero photograph shows from tablets up, not on phones", async ({
  page,
}) => {
  const photo = page.locator("main section").first().locator("img:visible");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(photo).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(photo).not.toHaveCount(0);
});
