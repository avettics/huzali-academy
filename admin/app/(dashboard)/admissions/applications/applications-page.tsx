"use client";

import { XIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader, Reference } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApplications, useIntakes } from "@/lib/academy/queries";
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

const col = dataTableColumns<ApplicationListItem>();

export function ApplicationsPage({ intakeId }: { intakeId?: string }) {
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const applications = useApplications({ status: TABS[tab].statuses, search: search.trim(), intakeId });
  const intakes = useIntakes();
  const intakeName = intakeId ? intakes.data?.find((i) => i.id === intakeId)?.name : undefined;

  const columns: DataTableColumn<ApplicationListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("submittedAt", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Applied" />,
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        col.accessor((row) => row.fullName ?? "", {
          id: "applicant",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Applicant" />,
          cell: ({ row }) => (
            <div className="flex flex-col gap-1">
              <Link
                href={`/admissions/applications/${row.original.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {row.original.fullName ?? <span className="text-muted-foreground italic">Details removed</span>}
              </Link>
              <Reference className="w-fit">{row.original.reference}</Reference>
            </div>
          ),
        }),
        col.accessor("programme", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Programme" />,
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
        title="Applications"
        description="Applications from the Academy website. Paying the registration fee doesn’t admit anyone: each application needs a decision here."
      />
      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList className="max-w-full overflow-x-auto">
          {Object.entries(TABS).map(([key, { label }]) => (
            <TabsTrigger key={key} value={key}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <DataTable
        label="Applications"
        columns={columns}
        data={applications.data}
        getRowId={(row) => row.id}
        isLoading={applications.isLoading}
        error={applications.error}
        onRetry={() => applications.refetch()}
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
              <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href="/admissions/applications" />}
              >
                Intake: {intakeName ?? "selected"}
                <XIcon data-icon="inline-end" aria-label="Show all intakes" />
              </Button>
            )}
          </DataTableToolbar>
        )}
      />
    </Page>
  );
}
