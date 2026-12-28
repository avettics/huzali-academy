import { expect, test } from "./support/test";

test("the skip link comes first and reaches the content", async ({ page }) => {
  await page.goto("/academy");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /Skip to/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});

test("the Academy menu works by keyboard", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "The Academy" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("link", { name: /Our Story/ }).first(),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toBeFocused();
});

test.describe("mobile menu", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("keeps keyboard focus inside, both ways round", async ({ page }) => {
    await page.goto("/courses");
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    const menu = page.getByRole("dialog");
    const close = menu.getByRole("button", { name: "Close" });
    const last = menu.getByRole("link", { name: "Apply Now" });
    await expect(close).toBeFocused();

    /*
     * Each stop is checked before the next key. At either end, focus rests
     * for a few milliseconds on a hidden guard, which passes it to the other
     * end: keys fired faster than that (never by a person) land in between.
     */
    const stops = await menu.locator("a[href], button").count();
    for (const [key, turn] of [
      ["Tab", last],
      ["Shift+Tab", close],
    ] as const) {
      for (let i = 0; i < stops * 2; i += 1) {
        const atEnd = await turn.evaluate((e) => e === document.activeElement);
        const before = await page.locator(":focus").elementHandle();
        await page.keyboard.press(key);
        await expect(menu.locator(":focus")).toHaveCount(1);
        if (atEnd) await expect(key === "Tab" ? close : last).toBeFocused();
        else
          expect(
            await page.evaluate((e) => e !== document.activeElement, before),
          ).toBe(true);
      }
    }
  });

  test("Escape closes it and returns to the button", async ({ page }) => {
    await page.goto("/courses");
    const open = page.getByRole("button", { name: "Open navigation menu" });
    await open.click();
    // Open means ready for the keyboard: focus has moved in.
    await expect(page.getByRole("dialog").locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(open).toBeFocused();
  });

  test("closes after going to another page", async ({ page }) => {
    await page.goto("/courses");
    await page.getByRole("button", { name: "Open navigation menu" }).click();
    await page
      .getByRole("dialog")
      .getByRole("link", { name: "Contact" })
      .click();
    await expect(page).toHaveURL(/\/contact$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
