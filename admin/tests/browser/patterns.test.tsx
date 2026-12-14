/*
 * Access states and page patterns rendered with FIXTURE data in real Chrome.
 * The access screens are the exact components the server gate renders; here
 * they are shown directly because reaching them in the app needs a live
 * Clerk session, which this environment does not have.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { render, screen } from "@testing-library/react";
import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { z } from "zod";

import {
  NotAnAdministratorScreen,
  ServiceUnavailableScreen,
  SessionNotVerifiedScreen,
} from "@/components/auth/access-screens";
import { ClerkNotConfigured } from "@/components/auth/clerk-not-configured";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableRowActions } from "@/components/data-table/row-actions";
import { DataTableSearch, DataTableToolbar, DataTableViewOptions } from "@/components/data-table/toolbar";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { FormField, RequiredFieldsNote } from "@/components/forms/form-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { ShellSkeleton } from "@/components/layout/shell-skeleton";
import { Page, PageHeader, PageSection, Reference } from "@/components/shared/page";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, formatMoney } from "@/lib/format";

import { FixtureShell, Providers } from "./fixtures";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    __esModule: true,
    default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(
      function Link(props, ref) {
        return React.createElement("a", { ...props, ref });
      },
    ),
  };
});
vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({ signOut: async () => undefined }) }));

async function shot(name: string) {
  await document.fonts.ready;
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: `__screenshots__/${name}.png` });
}

beforeEach(async () => {
  await page.viewport(1280, 800);
});

describe("access states", () => {
  it("sign-in not configured (no Clerk keys)", async () => {
    render(
      <Providers>
        <ClerkNotConfigured state={{ ok: false, reason: "missing" }} />
      </Providers>,
    );
    expect(screen.getByText("Sign-in isn’t available")).toBeTruthy();
    expect(screen.queryByRole("navigation")).toBeNull();
    await shot("20-sign-in-not-configured");
  });

  it("production keys refused on localhost", async () => {
    render(
      <Providers>
        <ClerkNotConfigured state={{ ok: false, reason: "production-key-on-localhost" }} />
      </Providers>,
    );
    expect(screen.getByText(/production sign-in keys/)).toBeTruthy();
  });

  it("access denied (not an administrator or suspended): no reason disclosed, sign-out offered", async () => {
    render(
      <Providers>
        <NotAnAdministratorScreen />
      </Providers>,
    );
    expect(screen.getByText("You don’t have access")).toBeTruthy();
    expect(screen.queryByText(/suspend/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    await shot("21-access-denied");
  });

  it("session not verified (401)", async () => {
    render(
      <Providers>
        <SessionNotVerifiedScreen />
      </Providers>,
    );
    expect(screen.getByText("Your session couldn’t be verified")).toBeTruthy();
    await shot("22-session-not-verified");
  });

  it("service unavailable with a reference, light and dark", async () => {
    const { unmount } = render(
      <Providers>
        <ServiceUnavailableScreen requestId="2f0c4d8e-fixture" />
      </Providers>,
    );
    expect(screen.getByText("Service unavailable")).toBeTruthy();
    expect(screen.getByText("2f0c4d8e-fixture")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    await shot("23-service-unavailable");
    unmount();
    render(
      <Providers theme="dark">
        <ServiceUnavailableScreen requestId="2f0c4d8e-fixture" />
      </Providers>,
    );
    await shot("24-service-unavailable-dark");
    document.documentElement.classList.remove("dark");
  });

  it("access check in progress shows a neutral skeleton, no navigation or data", async () => {
    render(
      <Providers>
        <ShellSkeleton />
      </Providers>,
    );
    expect(screen.getByRole("status", { name: "Checking access" })).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
    await shot("25-checking-access");
  });
});

/* FIXTURE records for the list-page pattern. Invented names and values. */
type FixtureRecord = {
  id: string;
  reference: string;
  name: string;
  status: string;
  amount: string;
  submittedAt: string;
};
const STATUS_TONES: Record<string, StatusTone> = {
  submitted: "info",
  under_review: "warning",
  accepted: "success",
  rejected: "danger",
};
const records: FixtureRecord[] = Array.from({ length: 12 }, (_, i) => ({
  id: String(i + 1),
  reference: `FIX-${String(1000 + i)}`,
  name: ["Fixture Applicant A", "Fixture Applicant B", "Fixture Applicant C", "Fixture Applicant D"][i % 4],
  status: ["submitted", "under_review", "accepted", "rejected"][i % 4],
  amount: String(100 * (i + 1)),
  submittedAt: new Date(Date.UTC(2026, 0, 1 + i, 9, 30)).toISOString(),
}));
const col = dataTableColumns<FixtureRecord>();
const columns: DataTableColumn<FixtureRecord>[] = col.columns([
  col.accessor("reference", {
    header: "Reference",
    enableHiding: false,
    enableSorting: false,
    cell: (c) => <Reference>{c.getValue()}</Reference>,
  }),
  col.accessor("name", { header: ({ column }) => <DataTableColumnHeader column={column} title="Name" /> }),
  col.accessor("status", {
    header: "Status",
    enableSorting: false,
    cell: (c) => <StatusBadge tone={STATUS_TONES[c.getValue()]}>{c.getValue().replace("_", " ")}</StatusBadge>,
  }),
  col.accessor("amount", {
    header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
    cell: (c) => formatMoney(c.getValue()),
  }),
  col.accessor("submittedAt", { header: "Submitted", enableSorting: false, cell: (c) => formatDateTime(c.getValue()) }),
  col.display({
    id: "actions",
    enableHiding: false,
    cell: ({ row }) => (
      <DataTableRowActions label={`Actions for ${row.original.reference}`}>
        <DropdownMenuItem>
          <ExternalLinkIcon />
          Open
        </DropdownMenuItem>
      </DataTableRowActions>
    ),
  }),
]);

describe("page patterns", () => {
  it("list page: header, toolbar, sortable table, pagination", async () => {
    function ListPage() {
      const [search, setSearch] = useState("");
      return (
        <Page>
          <PageHeader
            title="Fixture records"
            description="List page pattern with fixture data."
            actions={<Button>Primary action</Button>}
          />
          <DataTable
            label="Fixture records"
            columns={columns}
            data={records.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()))}
            getRowId={(r) => r.id}
            pageSizes={[10, 20]}
            toolbar={(table) => (
              <DataTableToolbar>
                <DataTableSearch label="Search fixture records" value={search} onChange={setSearch} delayMs={0} />
                <DataTableViewOptions table={table} />
              </DataTableToolbar>
            )}
          />
        </Page>
      );
    }
    render(
      <FixtureShell>
        <ListPage />
      </FixtureShell>,
    );
    expect(screen.getByRole("table", { name: "Fixture records" })).toBeTruthy();
    await shot("26-list-page-pattern");
    await userEvent.click(screen.getByRole("button", { name: "Columns" }));
    expect(await screen.findByRole("menuitemcheckbox", { name: "Submitted" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
  });

  it("form page: required markers, field errors, sensitive-action confirmation", async () => {
    const schema = z.object({ displayName: z.string().min(1, "Enter a name."), note: z.string().max(500).optional() });
    function FormPage() {
      const form = useForm({ resolver: zodResolver(schema), defaultValues: { displayName: "", note: "" } });
      const [confirming, setConfirming] = useState(false);
      return (
        <Page className="max-w-2xl">
          <PageHeader title="Form pattern" description="Fixture form showing validation and confirmation." />
          <PageSection>
            <form className="flex flex-col gap-5" noValidate onSubmit={form.handleSubmit(() => setConfirming(true))}>
              <RequiredFieldsNote />
              <FormField
                control={form.control}
                name="displayName"
                label="Name"
                required
                render={(field, aria) => <Input {...field} {...aria} />}
              />
              <FormField
                control={form.control}
                name="note"
                label="Note"
                description="Optional. Visible to other administrators."
                render={(field, aria) => <Textarea {...field} {...aria} />}
              />
              <div className="flex gap-2">
                <SubmitButton pending={false}>Save</SubmitButton>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </div>
            </form>
          </PageSection>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title="Verify this payment?"
            description="Fixture confirmation. In the app this records a decision that is hard to undo."
            confirmLabel="Verify payment"
            onConfirm={async () => {
              throw Object.assign(new Error("x"), {});
            }}
          />
        </Page>
      );
    }
    render(
      <FixtureShell>
        <FormPage />
      </FixtureShell>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Enter a name.")).toBeTruthy();
    await shot("27-form-validation");
    await userEvent.fill(screen.getByLabelText(/Name/), "Fixture value");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    await shot("28-confirm-dialog");
    await userEvent.click(screen.getByRole("button", { name: "Verify payment" }));
    expect(await screen.findByText(/may not have been recorded/)).toBeTruthy();
    await shot("29-confirm-dialog-error");
  });
});
