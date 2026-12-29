"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo } from "react";

import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { FilterTabs } from "@/components/data-table/filter-tabs";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader } from "@/components/shared/page";
import { InlineError } from "@/components/shared/inline-error";
import { StaleNotice } from "@/components/shared/stale-notice";
import { StatusBadge } from "@/components/shared/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useListState } from "@/hooks/use-list-state";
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

const FILTERS = { status: ["all", "received", "pending", "unsuccessful", "review"] } as const;

const col = dataTableColumns<SupportListItem>();

export function SupportPage() {
  const { filters, setFilter, search, setSearch, pagination, onPaginationChange } = useListState(FILTERS);
  const selected = filters.status;
  const summary = useSupportSummary();
  const needsReview = (summary.data?.review ?? 0) > 0;
  // Once nothing needs review, its filter disappears and the list shows all.
  const state: StateTab = selected === "review" && summary.data && !needsReview ? "all" : selected;
  const tabs = FILTERS.status.filter((key) => key !== "review" || needsReview || state === "review");
  const contributions = useSupportContributions({ status: STATES[state].statuses, search: search.trim() }, pagination);

  const columns: DataTableColumn<SupportListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("createdAt", {
          header: "Started",
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        col.accessor("fullName", {
          header: "Contributor",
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
          header: () => <span className="block text-right">Amount</span>,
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
      <Totals query={summary} />
      <FilterTabs
        label="Contribution status"
        value={state}
        onValueChange={(value) => setFilter("status", value)}
        options={tabs.map((key) => ({
          value: key,
          label: key === "review" && needsReview ? `${STATES[key].label} (${summary.data?.review})` : STATES[key].label,
        }))}
      >
        <DataTable
          label="Support contributions"
          columns={columns}
          data={contributions.data?.rows}
          getRowId={(row) => row.id}
          isLoading={contributions.isLoading}
          isUpdating={contributions.isPlaceholderData}
          error={contributions.error}
          onRetry={() => contributions.refetch()}
          server={{ hasNextPage: contributions.data?.hasNextPage, pagination, onPaginationChange }}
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
      </FilterTabs>
    </Page>
  );
}

/* A compact strip of totals: one row per currency, then the counts. */
function Totals({ query }: { query: UseQueryResult<SupportSummary> }) {
  const summary = query.data;
  if (query.isPending) return <Skeleton className="h-20 w-full rounded-xl" />;
  if (!summary)
    return <InlineError message="The totals couldn’t be loaded." error={query.error} onRetry={() => query.refetch()} />;
  const currencies = summary.totals.length
    ? summary.totals
    : [{ currency: "KES", succeeded: 0, grossMinor: 0, refundedMinor: 0, pendingRefundMinor: 0, netMinor: 0 }];
  return (
    <div className="flex flex-col gap-3">
      <StaleNotice query={query} />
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
