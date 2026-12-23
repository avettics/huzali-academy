"use client";

import { useMemo } from "react";

import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useAuditLog } from "@/lib/administration/queries";
import type { ApiData } from "@/lib/api/types";
import { formatDateTime, humanize } from "@/lib/format";

/*
 * The audit log: every change, by whom and when, newest first. Read-only;
 * the database refuses edits and deletions. Entries never contain
 * applicants' personal details. Pages of 50 load from the API on demand
 * ("Load older entries"); the table pages through what has loaded.
 */

type AuditEvent = ApiData<"/v1/admin/audit", "get">["events"][number];

const ACTOR: Record<AuditEvent["actorKind"], string> = {
  admin: "Administrator",
  public: "Applicant (website)",
  system: "System",
};

/* "payment.received" → "Payment received"; "intake.status_changed" → "Intake status changed". */
function describeAction(action: string) {
  const text = humanize(action.replace(/\./g, " "));
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

const col = dataTableColumns<AuditEvent>();

export function AuditPage() {
  const log = useAuditLog();
  const events = useMemo(() => log.data?.pages.flatMap((page) => page.events), [log.data]);

  const columns: DataTableColumn<AuditEvent>[] = useMemo(
    () =>
      col.columns([
        col.accessor("occurredAt", {
          header: "When",
          enableSorting: false,
          cell: (c) => <span className="whitespace-nowrap">{formatDateTime(c.getValue())}</span>,
        }),
        col.accessor("actorKind", {
          header: "Who",
          enableSorting: false,
          cell: ({ row }) =>
            row.original.actorKind === "admin" ? (
              <span className="break-all">{row.original.actorEmail ?? "Administrator"}</span>
            ) : (
              <StatusBadge tone={row.original.actorKind === "system" ? "info" : "neutral"}>
                {ACTOR[row.original.actorKind]}
              </StatusBadge>
            ),
        }),
        col.accessor("action", {
          header: "What",
          enableSorting: false,
          cell: (c) => <span className="font-medium">{describeAction(c.getValue())}</span>,
        }),
        col.accessor("entityType", {
          header: "Record",
          enableSorting: false,
          cell: (c) => <span className="text-muted-foreground">{humanize(c.getValue())}</span>,
        }),
        col.display({
          id: "details",
          header: () => <span className="sr-only">Details</span>,
          cell: ({ row }) => <EventDetails event={row.original} />,
        }),
      ]),
    [],
  );

  return (
    <Page>
      <PageHeader
        title="Audit log"
        description="Every change made in the admin portal, by the website and by the system, newest first. Entries can't be edited or deleted."
      />
      <DataTable
        label="Audit log"
        columns={columns}
        data={events}
        getRowId={(event) => String(event.id)}
        isLoading={log.isLoading}
        error={log.error}
        onRetry={() => log.refetch()}
        empty={{ title: "Nothing recorded yet", description: "Changes appear here as soon as they are made." }}
      />
      {log.hasNextPage && (
        <Button
          variant="outline"
          className="self-center"
          disabled={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          {log.isFetchingNextPage ? "Loading…" : "Load older entries"}
        </Button>
      )}
    </Page>
  );
}

/* The entry's recorded details, if any, in a dialog. */
function EventDetails({ event }: { event: AuditEvent }) {
  if (Object.keys(event.data).length === 0) return null;
  return (
    <div className="text-right">
      <Dialog>
        <DialogTrigger render={<Button variant="ghost" size="sm" />}>Details</DialogTrigger>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{describeAction(event.action)}</DialogTitle>
            <DialogDescription>
              {humanize(event.entityType)} · {formatDateTime(event.occurredAt)}
            </DialogDescription>
          </DialogHeader>
          <pre className="max-h-96 overflow-auto rounded-lg bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap">
            {JSON.stringify(event.data, null, 2)}
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
