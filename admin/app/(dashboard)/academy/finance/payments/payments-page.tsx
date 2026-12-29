"use client";

import { CheckCircle2Icon, RefreshCwIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ResolveIssueDialog } from "@/components/academy/resolve-issue-dialog";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { FilterTabs } from "@/components/data-table/filter-tabs";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { useCan } from "@/components/shared/require-permission";
import { Page, PageHeader, Reference } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PAYMENT_ATTEMPTS_LIMIT, usePaymentAttempts, usePaymentIssues } from "@/lib/academy/queries";
import {
  APPLICATION_STATUS,
  ENROLLMENT_STATUS,
  FEE_KIND,
  PAYMENT_ATTEMPT_STATUS,
  PAYMENT_ISSUE_KIND,
  paymentChannelLabel,
  RESOLUTION_OUTCOME,
} from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { PaymentAttempt, PaymentIssue } from "@/lib/api/types";
import { formatDateTime, formatMinorUnits } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

/*
 * Payments received online (Paystack hosted checkout), whatever they are
 * for: registration fees today, other fees as they are added. Money is only
 * ever recorded from Paystack's verified answer: staff can ask Paystack
 * again ("Re-check with Paystack") but can never mark a payment as paid.
 */

const attemptCol = dataTableColumns<PaymentAttempt>();
const issueCol = dataTableColumns<PaymentIssue>();

export function PaymentsPage() {
  const { api } = useAdminContext();
  const canReadApplications = useCan("academy.applications.read");
  const attempts = usePaymentAttempts();
  const [issueStatus, setIssueStatus] = useState<"open" | "resolved">("open");
  const issues = usePaymentIssues(issueStatus);
  const openIssues = usePaymentIssues("open");
  const [search, setSearch] = useState("");
  const [resolving, setResolving] = useState<PaymentIssue | null>(null);

  const { mutate: recheck, isPending: rechecking } = useAdminMutation({
    mutationFn: (attempt: PaymentAttempt) =>
      unwrap(
        api.POST("/v1/admin/academy/payment-attempts/{attemptId}/check", {
          params: { path: { attemptId: attempt.id } },
        }),
      ),
    invalidates: [RESOURCES.paymentAttempts, RESOURCES.paymentIssues, RESOURCES.paymentRefunds, RESOURCES.applications],
    failure: "Paystack couldn’t be reached. Try again.",
    success: (result, attempt) =>
      `${attempt.applicationReference}: ${PAYMENT_ATTEMPT_STATUS[result.status].label.toLowerCase()} according to Paystack.`,
  });

  const attemptColumns: DataTableColumn<PaymentAttempt>[] = useMemo(
    () =>
      attemptCol.columns([
        attemptCol.accessor("createdAt", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Started" />,
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        attemptCol.accessor("applicationReference", {
          header: "Application",
          enableSorting: false,
          cell: ({ row }) => (
            <ApplicationLink
              id={row.original.applicationId}
              reference={row.original.applicationReference}
              canRead={canReadApplications}
            />
          ),
        }),
        attemptCol.accessor("purpose", {
          header: "For",
          enableSorting: false,
          cell: ({ row }) => FEE_KIND[row.original.purpose],
        }),
        attemptCol.accessor("amountMinor", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
          cell: ({ row }) => (
            <span className="tabular-nums">{formatMinorUnits(row.original.amountMinor, row.original.currency)}</span>
          ),
        }),
        attemptCol.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = PAYMENT_ATTEMPT_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
        attemptCol.accessor((row) => paymentChannelLabel(row.channel), {
          id: "channel",
          header: "Method",
          enableSorting: false,
        }),
        attemptCol.accessor("reference", {
          header: "Paystack reference",
          enableSorting: false,
          cell: (c) => (
            <span className="flex items-center gap-2">
              <Reference>{c.getValue()}</Reference>
              {c.row.original.mode === "test" && <StatusBadge tone="neutral">Test</StatusBadge>}
            </span>
          ),
        }),
        attemptCol.accessor("lastCheckedAt", {
          header: "Last checked",
          enableSorting: false,
          cell: (c) => <span className="whitespace-nowrap text-muted-foreground">{formatDateTime(c.getValue())}</span>,
        }),
        attemptCol.display({
          id: "actions",
          enableHiding: false,
          cell: ({ row }) =>
            row.original.status === "succeeded" ? null : (
              <div className="flex justify-end">
                <Button variant="outline" size="sm" disabled={rechecking} onClick={() => recheck(row.original)}>
                  <RefreshCwIcon data-icon="inline-start" />
                  Re-check with Paystack
                </Button>
              </div>
            ),
        }),
      ]),
    [recheck, rechecking, canReadApplications],
  );

  const issueColumns: DataTableColumn<PaymentIssue>[] = useMemo(
    () =>
      issueCol.columns([
        issueCol.accessor("createdAt", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Found" />,
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        issueCol.accessor("applicationReference", {
          header: "Application",
          enableSorting: false,
          cell: ({ row }) => (
            <ApplicationLink
              id={row.original.applicationId}
              reference={row.original.applicationReference}
              canRead={canReadApplications}
            />
          ),
        }),
        issueCol.accessor("kind", {
          header: "Issue",
          enableSorting: false,
          cell: ({ row }) => {
            const kind = PAYMENT_ISSUE_KIND[row.original.kind];
            const facts = issueFacts(row.original);
            return (
              <div className="flex max-w-md min-w-64 flex-col gap-0.5 whitespace-normal">
                <span className="font-medium">{kind.label}</span>
                <span className="text-xs text-muted-foreground">{kind.description}</span>
                {facts && <span className="text-xs">{facts}</span>}
              </div>
            );
          },
        }),
        issueCol.accessor("resolutionNote", {
          header: "Resolution",
          enableSorting: false,
          cell: ({ row }) =>
            row.original.status === "resolved" ? (
              <div className="flex max-w-sm flex-col gap-0.5">
                {row.original.resolutionOutcome && (
                  <span className="font-medium">{RESOLUTION_OUTCOME[row.original.resolutionOutcome].label}</span>
                )}
                <span>{row.original.resolutionNote}</span>
                <span className="text-xs text-muted-foreground">{formatDateTime(row.original.resolvedAt)}</span>
              </div>
            ) : (
              <StatusBadge tone="warning">Open</StatusBadge>
            ),
        }),
        issueCol.display({
          id: "actions",
          enableHiding: false,
          cell: ({ row }) =>
            row.original.status === "open" ? (
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => setResolving(row.original)}>
                  <CheckCircle2Icon data-icon="inline-start" />
                  Resolve
                </Button>
              </div>
            ) : null,
        }),
      ]),
    [canReadApplications],
  );

  const term = search.trim().toLowerCase();
  const attemptRows = useMemo(
    () =>
      attempts.data?.filter((a) =>
        term ? [a.applicationReference, a.reference].some((v) => v.toLowerCase().includes(term)) : true,
      ),
    [attempts.data, term],
  );
  const openCount = openIssues.data?.length ?? 0;

  return (
    <Page>
      <PageHeader
        title="Registration payments"
        description="Payments received online through Paystack. A payment counts only when Paystack confirms it for the exact amount owed."
      />
      <Tabs defaultValue="payments">
        <TabsList aria-label="Payments">
          <TabsTrigger value="payments">Online payments</TabsTrigger>
          <TabsTrigger value="issues">Issues{openCount > 0 ? ` (${openCount})` : ""}</TabsTrigger>
        </TabsList>
        <TabsContent value="payments" className="mt-4">
          <DataTable
            label="Online payments"
            columns={attemptColumns}
            data={attemptRows}
            getRowId={(row) => row.id}
            isLoading={attempts.isLoading}
            error={attempts.error}
            onRetry={() => attempts.refetch()}
            resetPageOn={term}
            empty={
              term
                ? { title: "No matching payments", description: "Try another application or Paystack reference." }
                : {
                    title: "No online payments yet",
                    description: "Payments appear here as soon as someone starts paying online.",
                  }
            }
            toolbar={() => (
              <DataTableToolbar>
                <DataTableSearch
                  value={search}
                  onChange={setSearch}
                  label="Search payments"
                  placeholder="Search by application or Paystack reference"
                  delayMs={0}
                />
              </DataTableToolbar>
            )}
          />
          {(attempts.data?.length ?? 0) >= PAYMENT_ATTEMPTS_LIMIT && (
            <p className="mt-3 text-sm text-muted-foreground">
              These are the latest {PAYMENT_ATTEMPTS_LIMIT} payments. Earlier ones are on each application’s page.
            </p>
          )}
        </TabsContent>
        <TabsContent value="issues" className="mt-4">
          <FilterTabs
            label="Issue status"
            value={issueStatus}
            onValueChange={setIssueStatus}
            options={[
              { value: "open", label: "Open" },
              { value: "resolved", label: "Resolved" },
            ]}
            className="gap-3"
          >
            <DataTable
              label="Payment issues"
              columns={issueColumns}
              data={issues.data}
              getRowId={(row) => row.id}
              isLoading={issues.isLoading}
              error={issues.error}
              onRetry={() => issues.refetch()}
              empty={
                issueStatus === "open"
                  ? {
                      title: "No open issues",
                      description: "Mismatched or duplicate payments, refunds and disputes would appear here.",
                    }
                  : { title: "No resolved issues yet", description: "Resolved issues are kept here for the record." }
              }
              resetPageOn={issueStatus}
            />
          </FilterTabs>
        </TabsContent>
      </Tabs>
      <ResolveIssueDialog issue={resolving} onOpenChange={(open) => !open && setResolving(null)} />
    </Page>
  );
}

/* An application reference that opens the application (for staff who can read applications). */
function ApplicationLink({ id, reference, canRead }: { id: string; reference: string; canRead: boolean }) {
  return canRead ? (
    <Link href={`/academy/admissions/${id}`} className="hover:underline">
      <Reference>{reference}</Reference>
    </Link>
  ) : (
    <Reference>{reference}</Reference>
  );
}

/*
 * The facts staff need about a refund or dispute issue: how much, by when,
 * and what it may affect (the application's status and any enrolment).
 */
function issueFacts(issue: PaymentIssue): string | null {
  const d = issue.details;
  const parts: string[] = [];
  const refund = d.refund as { amountMinor?: number; currency?: string } | undefined;
  if (refund?.amountMinor !== undefined && refund.currency) {
    const amount = formatMinorUnits(refund.amountMinor, refund.currency);
    parts.push(issue.kind === "provider_reversed" ? `${amount} refunded${d.full ? " (all of it)" : ""}` : amount);
  }
  if (issue.kind === "dispute_opened" && typeof d.dueAt === "string") {
    parts.push(`respond by ${formatDateTime(d.dueAt)}`);
  }
  if (issue.kind === "dispute_resolved" && typeof d.resolution === "string") {
    parts.push(`outcome: ${d.resolution.replace(/[-_]/g, " ")}`);
  }
  if (issue.kind === "dispute_resolved" && d.awaitingRefund === true) {
    parts.push("refund not yet received: if it never arrives, reverse the payment");
  }
  // Which fees a refund came out of (unallocated money first).
  const changes = (d.allocationChanges as { kind?: string; fromMinor?: number; toMinor?: number }[] | undefined) ?? [];
  const currency = refund?.currency;
  if (issue.kind === "provider_reversed" && currency) {
    if (typeof d.creditUsedMinor === "number" && d.creditUsedMinor > 0)
      parts.push(`${formatMinorUnits(d.creditUsedMinor, currency)} from unallocated money`);
    for (const c of changes) {
      if (c.kind && c.fromMinor !== undefined && c.toMinor !== undefined)
        parts.push(
          `${FEE_KIND[c.kind as keyof typeof FEE_KIND]?.toLowerCase() ?? c.kind} ${formatMinorUnits(c.fromMinor, currency)} → ${formatMinorUnits(c.toMinor, currency)}`,
        );
    }
  }
  const status = d.applicationStatus as keyof typeof APPLICATION_STATUS | undefined;
  if (status && APPLICATION_STATUS[status]) parts.push(`application ${APPLICATION_STATUS[status].label.toLowerCase()}`);
  const enrollments = (d.enrollments as { status?: keyof typeof ENROLLMENT_STATUS }[] | undefined) ?? [];
  for (const e of enrollments) {
    if (e.status && ENROLLMENT_STATUS[e.status])
      parts.push(`enrolment ${ENROLLMENT_STATUS[e.status].label.toLowerCase()}`);
  }
  return parts.length ? parts.join(" · ") : null;
}
