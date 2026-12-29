"use client";

import Link from "next/link";
import { useMemo } from "react";

import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { FilterTabs } from "@/components/data-table/filter-tabs";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { useListState } from "@/hooks/use-list-state";
import type { EnquiryKind, EnquiryListItem, EnquiryStatus } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";
import { useEnquiries } from "@/lib/website/queries";
import { ENQUIRY_KIND, ENQUIRY_STATUS } from "@/lib/website/status";

/*
 * Partnership requests and contact messages from the Academy website,
 * newest first. Open ones (new or in progress) show by default.
 */

const KINDS = {
  all: { label: "All", kind: undefined },
  partnership: { label: "Partnerships", kind: "partnership" },
  contact: { label: "Messages", kind: "contact" },
} satisfies Record<string, { label: string; kind: EnquiryKind | undefined }>;

const STATES = {
  open: { label: "Open", statuses: ["new", "in_progress"] },
  closed: { label: "Closed", statuses: ["closed"] },
  all: { label: "All", statuses: [] },
} satisfies Record<string, { label: string; statuses: EnquiryStatus[] }>;

const FILTERS = { kind: ["all", "partnership", "contact"], status: ["open", "closed", "all"] } as const;

const col = dataTableColumns<EnquiryListItem>();

export function EnquiriesPage() {
  const { filters, setFilter, search, setSearch, pagination, onPaginationChange } = useListState(FILTERS);
  const { kind, status: state } = filters;
  const enquiries = useEnquiries(
    { kind: KINDS[kind].kind, status: STATES[state].statuses, search: search.trim() },
    pagination,
  );

  const columns: DataTableColumn<EnquiryListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("submittedAt", {
          header: "Received",
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        col.accessor("fullName", {
          header: "From",
          cell: ({ row }) => (
            <div className="flex flex-col gap-0.5">
              <Link
                href={`/academy/enquiries/${row.original.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {row.original.fullName}
              </Link>
              {row.original.organisation && (
                <span className="text-xs text-muted-foreground">{row.original.organisation}</span>
              )}
            </div>
          ),
        }),
        col.accessor("kind", {
          header: "Type",
          enableSorting: false,
          cell: ({ row }) => (
            <div className="flex flex-col gap-0.5">
              <span>{ENQUIRY_KIND[row.original.kind]}</span>
              {row.original.organisationType && (
                <span className="text-xs text-muted-foreground">{row.original.organisationType}</span>
              )}
            </div>
          ),
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = ENQUIRY_STATUS[row.original.status];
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
        title="Enquiries"
        description="Partnership requests and messages sent from the Academy website. Reply by email or phone, then record what you did here."
      />
      <FilterTabs
        label="Type of enquiry"
        value={kind}
        onValueChange={(value) => setFilter("kind", value)}
        options={FILTERS.kind.map((key) => ({ value: key, label: KINDS[key].label }))}
        className="gap-3"
      >
        <FilterTabs
          label="Enquiry status"
          value={state}
          onValueChange={(value) => setFilter("status", value)}
          options={FILTERS.status.map((key) => ({ value: key, label: STATES[key].label }))}
        >
          <DataTable
            label="Enquiries"
            columns={columns}
            data={enquiries.data?.rows}
            getRowId={(row) => row.id}
            isLoading={enquiries.isLoading}
            isUpdating={enquiries.isPlaceholderData}
            error={enquiries.error}
            onRetry={() => enquiries.refetch()}
            server={{ hasNextPage: enquiries.data?.hasNextPage, pagination, onPaginationChange }}
            empty={
              term
                ? { title: "No matching enquiries", description: "Try a name, email or organisation." }
                : state === "open"
                  ? { title: "Nothing waiting", description: "New partnership requests and messages appear here." }
                  : { title: "No enquiries here", description: "Try another tab." }
            }
            toolbar={() => (
              <DataTableToolbar>
                <DataTableSearch
                  value={search}
                  onChange={setSearch}
                  label="Search enquiries"
                  placeholder="Name, email or organisation"
                />
              </DataTableToolbar>
            )}
          />
        </FilterTabs>
      </FilterTabs>
    </Page>
  );
}
