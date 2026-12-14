"use client";

import { ArrowRightLeftIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { ChangeClassDialog, ENROLLMENT_ACTION, EnrollmentStatusDialog } from "@/components/academy/enrollment-dialogs";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableRowActions } from "@/components/data-table/row-actions";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader, Reference } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEnrollments, useIntakes } from "@/lib/academy/queries";
import { ENROLLMENT_STATUS, ENROLLMENT_TRANSITIONS, type EnrollmentStatusKey } from "@/lib/academy/status";
import type { EnrollmentListItem } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";

/*
 * Students: accepted applicants who have been enrolled (from their
 * application page). Here staff place them in classes and record when they
 * defer, withdraw or complete.
 */

const TABS = {
  current: { label: "Current", statuses: ["pending", "active"] },
  deferred: { label: "Deferred", statuses: ["deferred"] },
  completed: { label: "Completed", statuses: ["completed"] },
  withdrawn: { label: "Withdrawn", statuses: ["withdrawn"] },
  all: { label: "All", statuses: [] },
} satisfies Record<string, { label: string; statuses: EnrollmentStatusKey[] }>;
type Tab = keyof typeof TABS;

const col = dataTableColumns<EnrollmentListItem>();

export function EnrollmentsPage({ intakeId }: { intakeId?: string }) {
  const [tab, setTab] = useState<Tab>("current");
  const [search, setSearch] = useState("");
  const enrollments = useEnrollments({ status: TABS[tab].statuses, search: search.trim(), intakeId });
  const intakes = useIntakes();
  const intakeName = intakeId ? intakes.data?.find((i) => i.id === intakeId)?.name : undefined;
  const [changingClass, setChangingClass] = useState<EnrollmentListItem | null>(null);
  const [statusChange, setStatusChange] = useState<{
    enrollmentId: string;
    fullName: string;
    to: EnrollmentStatusKey;
  } | null>(null);

  const columns: DataTableColumn<EnrollmentListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("fullName", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Student" />,
          cell: ({ row }) => (
            <div className="flex flex-col gap-1">
              <Link
                href={`/admissions/applications/${row.original.application.id}`}
                className="font-medium underline-offset-4 hover:underline"
              >
                {row.original.fullName}
              </Link>
              <Reference className="w-fit">{row.original.application.reference}</Reference>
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
        col.accessor((row) => row.trainingClass?.name ?? "", {
          id: "class",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Class" />,
          cell: ({ row }) =>
            row.original.trainingClass ? (
              row.original.trainingClass.name
            ) : (
              <span className="text-muted-foreground">No class yet</span>
            ),
        }),
        col.accessor((row) => row.enrolledAt ?? "", {
          id: "enrolledAt",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Enrolled" />,
          cell: ({ row }) => <span className="whitespace-nowrap">{formatDateTime(row.original.enrolledAt)}</span>,
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = ENROLLMENT_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
        col.display({
          id: "actions",
          enableHiding: false,
          cell: ({ row }) => {
            const e = row.original;
            const ended = e.status === "withdrawn" || e.status === "completed";
            const next = ENROLLMENT_TRANSITIONS[e.status];
            if (ended) return null;
            return (
              <div className="flex justify-end">
                <DataTableRowActions label={`Actions for ${e.fullName}`}>
                  <DropdownMenuItem onClick={() => setChangingClass(e)}>
                    <ArrowRightLeftIcon />
                    Change class
                  </DropdownMenuItem>
                  {next.length > 0 && <DropdownMenuSeparator />}
                  {next.map((to) => (
                    <DropdownMenuItem
                      key={to}
                      variant={ENROLLMENT_ACTION[to].destructive ? "destructive" : "default"}
                      onClick={() => setStatusChange({ enrollmentId: e.id, fullName: e.fullName, to })}
                    >
                      {ENROLLMENT_ACTION[to].label}
                    </DropdownMenuItem>
                  ))}
                </DataTableRowActions>
              </div>
            );
          },
        }),
      ]),
    [],
  );

  const term = search.trim();
  return (
    <Page>
      <PageHeader
        title="Enrollments"
        description="Students enrolled from accepted applications. Enrol someone from their application page; place them in classes here."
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
        label="Enrollments"
        columns={columns}
        data={enrollments.data}
        getRowId={(row) => row.id}
        isLoading={enrollments.isLoading}
        error={enrollments.error}
        onRetry={() => enrollments.refetch()}
        empty={
          term
            ? { title: "No matching students", description: "Try a name or application reference." }
            : tab === "current"
              ? {
                  title: "No students yet",
                  description: "Accept an application, then use Enrol on the application page.",
                }
              : { title: `No ${TABS[tab].label.toLowerCase()} students`, description: "Try another tab." }
        }
        toolbar={() => (
          <DataTableToolbar>
            <DataTableSearch
              value={search}
              onChange={setSearch}
              label="Search students"
              placeholder="Name or reference"
            />
            {intakeId && (
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/admissions/enrollments" />}>
                Intake: {intakeName ?? "selected"}
                <XIcon data-icon="inline-end" aria-label="Show all intakes" />
              </Button>
            )}
          </DataTableToolbar>
        )}
      />
      <ChangeClassDialog enrollment={changingClass} onOpenChange={(open) => !open && setChangingClass(null)} />
      <EnrollmentStatusDialog change={statusChange} onOpenChange={(open) => !open && setStatusChange(null)} />
    </Page>
  );
}
