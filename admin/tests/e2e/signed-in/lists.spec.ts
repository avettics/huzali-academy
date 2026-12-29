import { expect, heading, open, SCREENS, test } from "./fixtures";

const admissions = SCREENS[2];
const applications = "/v1/admin/academy/applications";

test("applications are fetched a page at a time, and the page is kept in the address", async ({ page, api }) => {
  await open(page, admissions);
  await expect(page.getByText("Showing 1–20, more on the next page")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByRole("link", { name: "Applicant 27" })).toBeVisible();
  await expect(page).toHaveURL(/\?page=2$/);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Showing 41–47 of 47")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();

  await page.reload();
  await expect(page.getByText("Showing 41–47 of 47")).toBeVisible();
  await page.getByRole("link", { name: "Applicant 07" }).click();
  await expect(heading(page, "Applicant 07")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Showing 41–47 of 47")).toBeVisible();

  const asked = (await api.requests()).filter((r) => r.path === applications).map((r) => new URLSearchParams(r.query));
  expect(asked.every((query) => query.get("limit") === "21")).toBe(true);
  expect(new Set(asked.map((query) => query.get("offset") ?? "0"))).toEqual(new Set(["0", "20", "40"]));
});

test("a filter, a search or another page size starts again from page 1", async ({ page, api }) => {
  await page.goto("/academy/admissions?page=2");
  await expect(page.getByRole("link", { name: "Applicant 27" })).toBeVisible();
  await page.getByRole("tab", { name: "New" }).click();
  await expect(page).toHaveURL(/\?status=new$/);
  await expect(page.getByText("Showing 1–9 of 9")).toBeVisible();

  await page.getByRole("tab", { name: "All" }).click();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page).toHaveURL(/page=2/);
  await page.getByRole("searchbox", { name: "Search applications" }).fill("Applicant 05");
  await expect(page.getByText("Showing 1–1 of 1")).toBeVisible();
  // Names and phone numbers people search for stay out of the address and browser history.
  expect(page.url()).not.toContain("05");
  expect((await api.requests()).some((r) => r.path === applications && r.query.includes("search=Applicant"))).toBe(
    true,
  );

  await page.getByRole("button", { name: "Clear search" }).click();
  await page.getByRole("combobox", { name: "Rows per page" }).click();
  await page.getByRole("option", { name: "50" }).click();
  await expect(page.getByText("Showing 1–47 of 47")).toBeVisible();
  await expect(page).toHaveURL(/\?size=50$/);
});

test("an address with nonsense in it falls back to the full list", async ({ page }) => {
  await page.goto("/academy/admissions?status=nope&page=-3&size=7");
  await expect(page.getByText("Showing 1–20, more on the next page")).toBeVisible();
  await expect(page.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
});

test("complete lists sort in the browser and say so", async ({ page }) => {
  await open(page, SCREENS[5]);
  const names = page.getByRole("table", { name: "Programmes" }).getByRole("row").getByRole("link");
  await page.getByRole("button", { name: /^Name/ }).click();
  await expect(names).toHaveText(["Example Baking", "Example Computing", "Example Tailoring"]);
  await expect(page.getByRole("columnheader", { name: /Name/ })).toHaveAttribute("aria-sort", "ascending");
  await page.getByRole("button", { name: /^Name/ }).click();
  await expect(names).toHaveText(["Example Tailoring", "Example Computing", "Example Baking"]);
});

test("nothing found, and nothing there yet, say different things", async ({ page, api }) => {
  await open(page, admissions);
  await page.getByRole("searchbox", { name: "Search applications" }).fill("nobody at all");
  await expect(page.getByText("No matching applications")).toBeVisible();
  await api.use({ applications: 0 });
  await page.goto("/academy/admissions");
  await expect(page.getByText("No applications yet")).toBeVisible();
});

test("while loading, the table says so; when it fails, it explains and recovers", async ({ page, api }) => {
  await api.use({ faults: [{ path: applications, delayMs: 2500, times: 1 }] });
  await page.goto("/academy/admissions");
  await expect(page.getByRole("table", { name: "Applications" })).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("link", { name: "Applicant 47" })).toBeVisible();

  await api.use({
    faults: [{ path: applications, status: 400, code: "bad_request", message: "A synthetic failure." }],
  });
  await page.goto("/academy/admissions");
  await expect(page.getByText("A synthetic failure.")).toBeVisible({ timeout: 20_000 });
  await api.use({ faults: [] });
  await page.getByRole("button", { name: /try again/i }).click();
  await expect(page.getByRole("link", { name: "Applicant 47" })).toBeVisible();
});

test("the audit log loads more, keeps what it has when that fails, and can try again", async ({ page, api }) => {
  await open(page, SCREENS[17]);
  await expect(page.getByText("Showing 1–20 of 50")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await api.use({ keep: true, faults: [{ path: "/v1/admin/audit", status: 400, message: "A synthetic failure." }] });
  const more = page.getByRole("button", { name: "Load older entries" });
  await more.click();
  await expect(page.getByText("Older entries couldn’t be loaded. Try again.")).toBeVisible();
  await expect(page.getByText("Showing 21–40 of 50")).toBeVisible();
  await api.use({ keep: true, faults: [] });
  await more.click();
  // More rows, and still on the page being read.
  await expect(page.getByText("Showing 21–40 of 60")).toBeVisible();
});
