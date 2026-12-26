"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { SupportListItem, SupportStatus, SupportSummary } from "@/lib/api/types";
import { formatDateTime, formatMinorUnits } from "@/lib/format";
import { useSupportContributions, useSupportSummary } from "@/lib/support/queries";
import { CHANNEL, SUPPORT_STATUS } from "@/lib/support/status";

/*
 * Contributions from the website's Support page, newest first, with totals
 * from verified contributions. Kept apart from student payments.
 */

const STATES = {
  all: { label: "All", statuses: [] },
  received: { label: "Received", statuses: ["succeeded"] },
  pending: { label: "Pending", statuses: ["initializing", "pending", "unknown"] },
  unsuccessful: { label: "Unsuccessful", statuses: ["failed", "abandoned"] },
  /* Shown only while something needs review (an amount Paystack reported differently). */
  review: { label: "Needs review", statuses: ["mismatch"] },
} satisfies Record<string, { label: string; statuses: SupportStatus[] }>;
type StateTab = keyof typeof STATES;

const col = dataTableColumns<SupportListItem>();

export function SupportPage() {
  const [selected, setSelected] = useState<StateTab>("all");
  const [search, setSearch] = useState("");
  const summary = useSupportSummary();
  const needsReview = (summary.data?.review ?? 0) > 0;
  // Once nothing needs review, its filter disappears and the list shows all.
  const state: StateTab = selected === "review" && !needsReview ? "all" : selected;
  const tabs = (Object.keys(STATES) as StateTab[]).filter((key) => key !== "review" || needsReview);
  const contributions = useSupportContributions({ status: STATES[state].statuses, search: search.trim() });

  const columns: DataTableColumn<SupportListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("createdAt", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Started" />,
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        col.accessor("fullName", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Contributor" />,
          cell: ({ row }) => (
            <div className="flex flex-col gap-0.5">
              <Link
                href={`/academy/finance/support/${row.original.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {row.original.fullName}
              </Link>
              <span className="font-mono text-xs text-muted-foreground">{row.original.reference}</span>
            </div>
          ),
        }),
        col.accessor("amountMinor", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" className="justify-end" />,
          cell: ({ row }) => (
            <div className="flex flex-col items-end gap-0.5 whitespace-nowrap tabular-nums">
              <span>{formatMinorUnits(row.original.amountMinor, row.original.currency)}</span>
              {row.original.refundedMinor > 0 && (
                <span className="text-xs text-muted-foreground">
                  {formatMinorUnits(row.original.refundedMinor, row.original.currency)} refunded
                </span>
              )}
              {row.original.pendingRefundMinor > 0 && (
                <span className="text-xs text-muted-foreground">
                  {formatMinorUnits(row.original.pendingRefundMinor, row.original.currency)} refund pending
                </span>
              )}
            </div>
          ),
        }),
        col.accessor("channel", {
          header: "Method",
          enableSorting: false,
          cell: (c) => (c.getValue() ? (CHANNEL[c.getValue()!] ?? c.getValue()) : "—"),
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = SUPPORT_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
      ]),
    [],
  );

  return (
    <Page>
      <PageHeader
        title="Support payments"
        description="Contributions from the website's Support page. Only payments Paystack has confirmed are counted. Refunds are made in Paystack and recorded here automatically."
      />
      <Totals summary={summary.data} loading={summary.isLoading} />
      <Tabs value={state} onValueChange={(value) => setSelected(value as StateTab)}>
        <TabsList aria-label="Status">
          {tabs.map((key) => (
            <TabsTrigger key={key} value={key}>
              {STATES[key].label}
              {key === "review" ? ` (${summary.data?.review})` : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <DataTable
        label="Support contributions"
        columns={columns}
        data={contributions.data}
        getRowId={(row) => row.id}
        isLoading={contributions.isLoading}
        error={contributions.error}
        onRetry={() => contributions.refetch()}
        empty={
          search.trim()
            ? { title: "No matching contributions", description: "Try a name, email or HZS reference." }
            : { title: "No contributions here", description: "Contributions from the Support page appear here." }
        }
        toolbar={() => (
          <DataTableToolbar>
            <DataTableSearch
              value={search}
              onChange={setSearch}
              label="Search contributions"
              placeholder="Name, email or reference"
            />
          </DataTableToolbar>
        )}
      />
    </Page>
  );
}

/* A compact strip of totals: one row per currency, then the counts. */
function Totals({ summary, loading }: { summary: SupportSummary | undefined; loading: boolean }) {
  if (loading) return <Skeleton className="h-20 w-full rounded-xl" />;
  if (!summary) return null;
  const currencies = summary.totals.length
    ? summary.totals
    : [{ currency: "KES", succeeded: 0, grossMinor: 0, refundedMinor: 0, pendingRefundMinor: 0, netMinor: 0 }];
  return (
    <div className="flex flex-col gap-3">
      {currencies.map((t) => (
        <dl
          key={t.currency}
          className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border p-4 text-sm sm:grid-cols-3 lg:grid-cols-5"
        >
          <Stat label="Received (gross)" value={formatMinorUnits(t.grossMinor, t.currency)} />
          <Stat label="Refunded" value={formatMinorUnits(t.refundedMinor, t.currency)} />
          <Stat label="Net" value={formatMinorUnits(t.netMinor, t.currency)} strong />
          <Stat label="Contributions received" value={String(t.succeeded)} />
          <Stat
            label="Refunds in progress"
            value={formatMinorUnits(t.pendingRefundMinor, t.currency)}
            hint="Not yet subtracted"
          />
        </dl>
      ))}
      <p className="text-xs text-muted-foreground">
        {summary.pending} pending · {summary.failed} failed · {summary.abandoned} not completed
        {summary.review > 0 ? ` · ${summary.review} need review` : ""}
        {summary.mode === "test" ? " · Paystack test mode" : ""}
      </p>
    </div>
  );
}

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={strong ? "font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
