import { expect, test } from "./support/test";

test("the site is light until a theme is chosen, then remembers it", async ({
  page,
}) => {
  const hydration: string[] = [];
  page.on("console", (message) => {
    if (/hydrat/i.test(message.text())) hydration.push(message.text());
  });
  const html = page.locator("html");
  const barColour = page.locator('meta[name="theme-color"]');

  await page.goto("/");
  await expect(html).not.toHaveClass(/dark/);
  await expect(barColour).toHaveCount(1);
  const light = await barColour.getAttribute("content");

  await page.locator("label[title=Dark]").click();
  await expect(html).toHaveClass(/dark/);
  await expect(barColour).not.toHaveAttribute("content", light!);

  await page.reload();
  await expect(html).toHaveClass(/dark/);
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(hydration).toEqual([]);
});

test("the System theme follows the device", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.locator("label[title=System]").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});
