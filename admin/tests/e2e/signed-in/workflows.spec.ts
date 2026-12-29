import type { Page } from "@playwright/test";

import { expect, heading, id, open, SCREENS, test } from "./fixtures";

/* The work administrators do, on synthetic records. What each request sent is checked, not only the screen. */
const application = SCREENS[3];
const applicationPath = `/v1/admin/academy/applications/${id(6, 46)}`;
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("accepting an application: confirmed, sent once, and every figure it changes is refreshed", async ({
  page,
  api,
}) => {
  await open(page, application);
  await page.getByRole("button", { name: "Accept" }).click();
  await dialog(page, "Accept application").getByLabel("Internal note").fill("Meets the requirements.");
  await dialog(page, "Accept application").getByRole("button", { name: "Accept", exact: true }).dblclick();
  await expect(toast(page, "HZ-TEST-0046: accepted.")).toBeVisible();
  await expect(dialog(page, "Accept application")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(0);
  await expect(page.getByText("Note: Meets the requirements.")).toBeVisible();
  expect(await api.changes()).toMatchObject([
    { path: `${applicationPath}/decisions`, body: { decision: "accept", reason: "Meets the requirements." } },
  ]);

  await page.getByRole("link", { name: "Admissions", exact: true }).first().click();
  await expect(page.getByRole("row", { name: /Applicant 46/ })).toContainText("Accepted");
});

test("a decision someone else already made: refused, explained, and the page brought up to date", async ({
  page,
  api,
}) => {
  await open(page, application);
  await page.getByRole("button", { name: "Reject" }).click();
  await api.use({
    keep: true,
    faults: [
      {
        method: "POST",
        path: applicationPath,
        status: 409,
        code: "invalid_transition",
        message: "This application has changed since you opened it.",
      },
    ],
  });
  const before = (await api.requests()).filter((r) => r.path === applicationPath).length;
  await dialog(page, "Reject application").getByRole("button", { name: "Reject", exact: true }).click();
  await expect(dialog(page, "Reject application").getByRole("alert")).toContainText("has changed since you opened it");
  await expect
    .poll(async () => (await api.requests()).filter((r) => r.path === applicationPath).length)
    .toBeGreaterThan(before);
});

test("a decision whose answer is lost is not repeated, and what was typed stays", async ({ page, api }) => {
  await open(page, application);
  await page.getByRole("button", { name: "Waitlist" }).click();
  const form = dialog(page, "Waitlist application");
  await form.getByLabel("Internal note").fill("Keep this text.");
  await api.use({ keep: true, faults: [{ method: "POST", path: applicationPath, status: 0 }] });
  // Counted in the page: a browser may itself resend on a reused connection that closes without an answer.
  let sent = 0;
  page.on(
    "request",
    (request) => (sent += Number(request.method() === "POST" && request.url().includes("/decisions"))),
  );
  await form.getByRole("button", { name: "Waitlist", exact: true }).click();
  await expect(form.getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await expect(form.getByLabel("Internal note")).toHaveValue("Keep this text.");
  expect(sent).toBe(1);
});

test("a refresh that fails keeps the information and says it may be old", async ({ page, api }) => {
  await open(page, application);
  await api.use({ keep: true, faults: [{ method: "GET", path: applicationPath, exact: true, status: 400 }] });
  await page.getByRole("button", { name: "Withdraw" }).click();
  await dialog(page, "Withdraw application").getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText("This may be out of date")).toBeVisible();
  await expect(page.getByText("Example Edition")).toBeVisible();
  await api.use({ keep: true, faults: [] });
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("This may be out of date")).toHaveCount(0);
});

test("a record that doesn't exist says so", async ({ page }) => {
  await page.goto(`/academy/admissions/${id(6, 9999)}`);
  await expect(page.getByRole("heading", { name: /not found|doesn’t exist|couldn’t be found/i })).toBeVisible();
});

test("payments: Paystack's answer replaces the status; an unreachable Paystack is reported", async ({ page, api }) => {
  await open(page, SCREENS[9]);
  const row = page.getByRole("row", { name: /hz_test_0002/ });
  await expect(row).toContainText("In progress");
  await api.use({ keep: true, faults: [{ method: "POST", path: "/v1/admin/academy/payment-attempts", status: 0 }] });
  await row.getByRole("button", { name: "Re-check with Paystack" }).click();
  await expect(toast(page, /couldn’t|reach|connect/i)).toBeVisible();
  await expect(row).toContainText("In progress");
  await api.use({ keep: true, faults: [] });
  await row.getByRole("button", { name: "Re-check with Paystack" }).click();
  await expect(toast(page, "HZ-TEST-0046: paid according to Paystack.")).toBeVisible();
  await expect(row).toContainText("Paid");
});

test("payments: an issue is resolved only with an outcome and a note", async ({ page, api }) => {
  await open(page, SCREENS[9]);
  await page.getByRole("tab", { name: "Issues (1)" }).click();
  await page.getByRole("button", { name: "Resolve" }).click();
  const form = dialog(page, "Resolve payment issue");
  await form.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(form.locator('[aria-invalid="true"]').first()).toBeVisible();
  expect(await api.changes()).toEqual([]);
  await form.getByRole("radio", { name: "Refer to admissions" }).click();
  await form.getByLabel(/What was done/).fill("Checked with the applicant.");
  await form.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(toast(page, "Issue resolved.")).toBeVisible();
  await expect(page.getByText("No open issues")).toBeVisible();
  expect(await api.changes()).toMatchObject([
    { body: { outcome: "refer_to_admissions", note: "Checked with the applicant." } },
  ]);
  await page.getByRole("tab", { name: "Resolved" }).click();
  await expect(page.getByText("Checked with the applicant.")).toBeVisible();
});

test("payments: money is allocated by the API, which has the last word on the amount", async ({ page, api }) => {
  await open(page, application);
  await page.getByRole("button", { name: "Allocate" }).click();
  const form = dialog(page, "Allocate unallocated money");
  await form.getByRole("combobox", { name: /Fee/ }).click();
  await page.getByRole("option", { name: /Tuition/ }).click();
  await form.getByLabel(/Amount/).fill("600");
  await form.getByLabel(/Reason/).fill("Towards tuition.");
  await form.getByRole("button", { name: "Allocate", exact: true }).click();
  await expect(form.getByText("This is more than the payment has unallocated.")).toBeVisible();
  await expect(form.getByLabel(/Amount/)).toHaveAttribute("aria-invalid", "true");
  await form.getByLabel(/Amount/).fill("500");
  await form.getByRole("button", { name: "Allocate", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Allocate" })).toHaveCount(0);
  expect((await api.changes()).map((change) => change.status)).toEqual([400, 200]);
});

test("programmes: required fields, a slug already in use, then created", async ({ page, api }) => {
  await open(page, SCREENS[5]);
  await page.getByRole("button", { name: "New programme" }).click();
  const form = page.getByRole("dialog");
  const save = form.locator('button[type="submit"]');
  await save.click();
  await expect(form.getByLabel(/^Name/)).toBeFocused();
  await expect(form.getByLabel(/^Name/)).toHaveAttribute("aria-invalid", "true");
  expect(await api.changes()).toEqual([]);

  await form.getByLabel(/^Name/).fill("Example Weaving");
  await form.getByLabel(/^Slug/).fill("example-baking");
  await save.click();
  await expect(form.getByText("Another programme uses this slug.")).toBeVisible();
  await expect(form.getByLabel(/^Slug/)).toBeFocused();
  await form.getByLabel(/^Slug/).fill("example-weaving");
  await save.click();
  await expect(form).toHaveCount(0);
  expect((await api.changes()).map((change) => change.status)).toEqual([400, 201]);
});

test("programmes: modules are put in another order", async ({ page, api }) => {
  await open(page, SCREENS[6]);
  await page.getByRole("button", { name: "Move “Introduction” down" }).click();
  const modules = page.getByRole("list", { name: "Curriculum modules" }).getByRole("listitem");
  await expect(modules.first()).toContainText("Practice");
  expect(await api.changes()).toMatchObject([{ method: "PUT", body: { moduleIds: [id(3, 11), id(3, 10)] } }]);
});

test("intakes: suspending asks first, and Cancel changes nothing", async ({ page, api }) => {
  await open(page, SCREENS[8]);
  await page.getByRole("button", { name: "Suspend" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Suspend intake?" });
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);
  expect(await api.changes()).toEqual([]);
  await page.getByRole("button", { name: "Suspend" }).click();
  await confirm.getByRole("button", { name: "Suspend intake" }).dblclick();
  await expect(toast(page, "Intake suspended.")).toBeVisible();
  await expect(heading(page, /Suspended/)).toBeVisible();
  expect(await api.changes()).toMatchObject([{ body: { status: "suspended" } }]);
});

test("intakes: closing a programme that fails tells the administrator", async ({ page, api }) => {
  await open(page, SCREENS[8]);
  await api.use({
    keep: true,
    faults: [{ method: "PATCH", path: "/v1/admin/academy/offerings", status: 409, message: "A synthetic refusal." }],
  });
  await page.getByRole("button", { name: "Actions for Example Tailoring" }).click();
  await page.getByRole("menuitem", { name: /close|stop/i }).click();
  await expect(toast(page, "A synthetic refusal.")).toBeVisible();
});

test("students: a status change is confirmed and shown", async ({ page, api }) => {
  await open(page, SCREENS[4]);
  await page.getByRole("button", { name: /Actions for Student 2/ }).click();
  await page.getByRole("menuitem", { name: "Defer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Defer", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Student 2/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "Deferred" }).click();
  await expect(page.getByRole("row", { name: /Student 2/ })).toContainText("Deferred");
  expect(await api.changes()).toMatchObject([{ body: { status: "deferred" } }]);
});

test("enquiries: follow-up is recorded with its note", async ({ page, api }) => {
  await open(page, SCREENS[13]);
  await page.getByRole("button", { name: "Start follow-up" }).click();
  await dialog(page, "Start follow-up").getByLabel(/Note/).fill("Replied by email.");
  await dialog(page, "Start follow-up").getByRole("button", { name: "Start follow-up" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Replied by email.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start follow-up" })).toHaveCount(0);
  expect(await api.changes()).toMatchObject([{ body: { status: "in_progress", note: "Replied by email." } }]);
});

test("support contributions are checked with Paystack", async ({ page, api }) => {
  await open(page, SCREENS[11]);
  await page.getByRole("button", { name: "Check with Paystack" }).click();
  await expect(toast(page, "Checked with Paystack.")).toBeVisible();
  expect(await api.changes()).toHaveLength(1);
});

test("administrators: invite with chosen permissions, change them, suspend", async ({ page, api }) => {
  await open(page, SCREENS[16]);
  await page.getByRole("button", { name: "Invite administrator" }).click();
  const invite = dialog(page, "Invite an administrator");
  await invite.getByLabel(/Email address/).fill("not an address");
  await invite.getByLabel(/^Name/).fill("New Person");
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await expect(invite.getByLabel(/Email address/)).toHaveAttribute("aria-invalid", "true");
  await invite.getByLabel(/Email address/).fill("new.person@example.test");
  await invite.getByRole("checkbox", { name: /View applications/ }).click();
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await expect(invite).toHaveCount(0);
  await expect(page.getByRole("row", { name: /new\.person@example\.test/ })).toBeVisible();

  await page.getByRole("button", { name: "Actions for Second Administrator" }).click();
  await page.getByRole("menuitem", { name: /permissions/i }).click();
  const permissions = dialog(page, "Permissions for Second Administrator");
  await permissions.getByRole("checkbox", { name: /Read the audit log/ }).click();
  await permissions.getByRole("button", { name: "Save permissions" }).click();
  await expect(toast(page, "Permissions updated for Second Administrator.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Second Administrator/ })).toContainText("3 permissions");

  await page.getByRole("button", { name: "Actions for Second Administrator" }).click();
  await page.getByRole("menuitem", { name: /suspend/i }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /suspend/i })
    .click();
  await expect(page.getByRole("row", { name: /Second Administrator/ })).toContainText("Suspended");
  expect((await api.changes()).map((change) => `${change.method} ${change.status}`)).toEqual([
    "POST 201",
    "PUT 200",
    "POST 204",
  ]);
});

test("settings: a value outside its limits is refused, a good one is saved", async ({ page, api }) => {
  await open(page, SCREENS[18]);
  await page.getByRole("button", { name: "Change Time to pay the registration fee" }).click();
  const field = page
    .getByRole("spinbutton")
    .or(page.getByRole("textbox", { name: /Time to pay/ }))
    .first();
  await field.fill("0");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(/./);
  expect(await api.changes()).toEqual([]);
  await field.fill("72");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(toast(page, "Time to pay the registration fee updated.")).toBeVisible();
  await expect(page.getByText("72 hours")).toBeVisible();
});

test("the overview counts what is waiting, and the bell leads to it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Notifications: 22 waiting" }).click();
  await page.getByRole("menuitem", { name: /9 new applications/ }).click();
  await expect(heading(page, "Admissions")).toBeVisible();
});
