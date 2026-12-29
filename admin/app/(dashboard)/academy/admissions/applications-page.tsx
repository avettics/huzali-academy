"use client";

import { XIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";

import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { FilterTabs } from "@/components/data-table/filter-tabs";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader, Reference } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useListState } from "@/hooks/use-list-state";
import { useIntakeName } from "@/hooks/use-intake-name";
import { useApplications } from "@/lib/academy/queries";
import { APPLICATION_STATUS, REGISTRATION_STATE } from "@/lib/academy/status";
import type { ApplicationListItem, ApplicationStatus } from "@/lib/api/types";
import { formatDateTime, formatMinorUnits } from "@/lib/format";

/*
 * Applications from the Academy website, newest first. Tabs follow the
 * review: new ones, those being looked at, decided, and closed (rejected,
 * withdrawn, or lapsed because the registration fee went unpaid).
 */

const TABS = {
  all: { label: "All", statuses: [] },
  new: { label: "New", statuses: ["submitted"] },
  review: { label: "Under review", statuses: ["under_review"] },
  waitlisted: { label: "Waitlisted", statuses: ["waitlisted"] },
  accepted: { label: "Accepted", statuses: ["accepted"] },
  closed: { label: "Closed", statuses: ["rejected", "withdrawn", "lapsed"] },
} satisfies Record<string, { label: string; statuses: ApplicationStatus[] }>;
type Tab = keyof typeof TABS;

const FILTERS = { status: ["all", "new", "review", "waitlisted", "accepted", "closed"] } as const;

const col = dataTableColumns<ApplicationListItem>();

export function ApplicationsPage() {
  const intakeId = useSearchParams().get("intake") ?? undefined;
  const { filters, setFilter, search, setSearch, pagination, onPaginationChange } = useListState(FILTERS);
  const tab: Tab = filters.status;
  const applications = useApplications({ status: TABS[tab].statuses, search: search.trim(), intakeId }, pagination);
  const intakeName = useIntakeName(intakeId, applications.data?.rows[0]?.intake);

  const columns: DataTableColumn<ApplicationListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("submittedAt", {
          header: "Applied",
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        col.accessor((row) => row.fullName ?? "", {
          id: "applicant",
          header: "Applicant",
          cell: ({ row }) => (
            <div className="flex flex-col gap-1">
              <Link
                href={`/academy/admissions/${row.original.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {row.original.fullName ?? <span className="text-muted-foreground italic">Details removed</span>}
              </Link>
              <Reference className="w-fit">{row.original.reference}</Reference>
            </div>
          ),
        }),
        col.accessor("programme", {
          header: "Programme",
          cell: ({ row }) => (
            <div className="flex flex-col gap-0.5">
              <span>{row.original.programme}</span>
              <span className="text-xs text-muted-foreground">{row.original.intake.name}</span>
            </div>
          ),
        }),
        col.accessor((row) => row.registrationFee?.state ?? "none", {
          id: "fee",
          header: "Registration fee",
          enableSorting: false,
          cell: ({ row }) => {
            const fee = row.original.registrationFee;
            if (!fee) return <span className="text-muted-foreground">—</span>;
            const state = REGISTRATION_STATE[fee.state];
            return (
              <div className="flex items-center gap-2 whitespace-nowrap">
                <StatusBadge tone={state.tone}>{state.label}</StatusBadge>
                <span className="text-muted-foreground tabular-nums">
                  {formatMinorUnits(fee.amountMinor, fee.currency)}
                </span>
              </div>
            );
          },
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = APPLICATION_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
      ]),
    [],
  );

  const term = search.trim();
  return (
    <Page>
      <PageHeader
        title="Admissions"
        description="Applications from the Academy website. Paying the registration fee doesn’t admit anyone: each application needs a decision here."
      />
      <FilterTabs
        label="Application status"
        value={tab}
        onValueChange={(value) => setFilter("status", value)}
        options={FILTERS.status.map((key) => ({ value: key, label: TABS[key].label }))}
      >
        <DataTable
          label="Applications"
          columns={columns}
          data={applications.data?.rows}
          getRowId={(row) => row.id}
          isLoading={applications.isLoading}
          isUpdating={applications.isPlaceholderData}
          error={applications.error}
          onRetry={() => applications.refetch()}
          server={{ hasNextPage: applications.data?.hasNextPage, pagination, onPaginationChange }}
          empty={
            term
              ? { title: "No matching applications", description: "Try a reference, name, email or phone number." }
              : tab === "all"
                ? {
                    title: "No applications yet",
                    description: "Applications appear here as soon as someone applies on the Academy website.",
                  }
                : { title: `Nothing ${TABS[tab].label.toLowerCase()}`, description: "Try another tab." }
          }
          toolbar={() => (
            <DataTableToolbar>
              <DataTableSearch
                value={search}
                onChange={setSearch}
                label="Search applications"
                placeholder="Reference, name, email or phone"
              />
              {intakeId && (
                <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/academy/admissions" />}>
                  Intake: {intakeName ?? "selected"}
                  <XIcon data-icon="inline-end" aria-label="Show all intakes" />
                </Button>
              )}
            </DataTableToolbar>
          )}
        />
      </FilterTabs>
    </Page>
  );
}
