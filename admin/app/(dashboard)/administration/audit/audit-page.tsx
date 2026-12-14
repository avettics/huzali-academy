"use client";

import { Fragment, useState } from "react";

import { Page, PageHeader } from "@/components/shared/page";
import { EmptyState, ErrorState, LoadingState } from "@/components/shared/states";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuditLog } from "@/lib/administration/queries";
import type { ApiData } from "@/lib/api/types";
import { formatDateTime, humanize } from "@/lib/format";

/*
 * The audit log: every change, by whom and when, newest first. Read-only;
 * the database refuses edits and deletions. Entries never contain
 * applicants' personal details.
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

export function AuditPage() {
  const log = useAuditLog();
  const [open, setOpen] = useState<number | null>(null);
  const events = log.data?.pages.flatMap((page) => page.events) ?? [];

  return (
    <Page>
      <PageHeader
        title="Audit log"
        description="Every change made in the admin portal, by the website and by the system, newest first. Entries can't be edited or deleted."
      />
      {log.isLoading ? (
        <LoadingState label="Loading the audit log" rows={6} />
      ) : log.error ? (
        <ErrorState
          action={
            <Button variant="outline" onClick={() => log.refetch()}>
              Try again
            </Button>
          }
        />
      ) : events.length === 0 ? (
        <EmptyState title="Nothing recorded yet" description="Changes appear here as soon as they are made." />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Who</TableHead>
                  <TableHead>What</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead className="text-right">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((event) => {
                  const hasData = Object.keys(event.data).length > 0;
                  return (
                    <Fragment key={event.id}>
                      <TableRow>
                        <TableCell className="whitespace-nowrap">{formatDateTime(event.occurredAt)}</TableCell>
                        <TableCell>
                          {event.actorKind === "admin" ? (
                            <span className="break-all">{event.actorEmail ?? "Administrator"}</span>
                          ) : (
                            <StatusBadge tone={event.actorKind === "system" ? "info" : "neutral"}>
                              {ACTOR[event.actorKind]}
                            </StatusBadge>
                          )}
                        </TableCell>
                        <TableCell className="font-medium">{describeAction(event.action)}</TableCell>
                        <TableCell className="text-muted-foreground">{humanize(event.entityType)}</TableCell>
                        <TableCell className="text-right">
                          {hasData ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-expanded={open === event.id}
                              onClick={() => setOpen(open === event.id ? null : event.id)}
                            >
                              {open === event.id ? "Hide" : "Show"}
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                      {open === event.id && (
                        <TableRow>
                          <TableCell colSpan={5} className="bg-muted/40">
                            <pre className="max-h-80 overflow-auto font-mono text-xs whitespace-pre-wrap">
                              {JSON.stringify(event.data, null, 2)}
                            </pre>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </div>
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
        </div>
      )}
    </Page>
  );
}
