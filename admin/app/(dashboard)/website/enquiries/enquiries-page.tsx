"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
type KindTab = keyof typeof KINDS;

const STATES = {
  open: { label: "Open", statuses: ["new", "in_progress"] },
  closed: { label: "Closed", statuses: ["closed"] },
  all: { label: "All", statuses: [] },
} satisfies Record<string, { label: string; statuses: EnquiryStatus[] }>;
type StateTab = keyof typeof STATES;

const col = dataTableColumns<EnquiryListItem>();

export function EnquiriesPage() {
  const [kind, setKind] = useState<KindTab>("all");
  const [state, setState] = useState<StateTab>("open");
  const [search, setSearch] = useState("");
  const enquiries = useEnquiries({ kind: KINDS[kind].kind, status: STATES[state].statuses, search: search.trim() });

  const columns: DataTableColumn<EnquiryListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("submittedAt", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Received" />,
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        col.accessor("fullName", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="From" />,
          cell: ({ row }) => (
            <div className="flex flex-col gap-0.5">
              <Link
                href={`/website/enquiries/${row.original.id}`}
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
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={kind} onValueChange={(value) => setKind(value as KindTab)}>
          <TabsList>
            {Object.entries(KINDS).map(([key, { label }]) => (
              <TabsTrigger key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Tabs value={state} onValueChange={(value) => setState(value as StateTab)}>
          <TabsList aria-label="Status">
            {Object.entries(STATES).map(([key, { label }]) => (
              <TabsTrigger key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <DataTable
        label="Enquiries"
        columns={columns}
        data={enquiries.data}
        getRowId={(row) => row.id}
        isLoading={enquiries.isLoading}
        error={enquiries.error}
        onRetry={() => enquiries.refetch()}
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
    </Page>
  );
}
