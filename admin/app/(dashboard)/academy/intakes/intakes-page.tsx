"use client";

import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { NewIntakeDialog } from "@/components/academy/intake-dialogs";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useIntakes } from "@/lib/academy/queries";
import { INTAKE_STATUS } from "@/lib/academy/status";
import type { IntakeListItem } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format";

const col = dataTableColumns<IntakeListItem>();

export function IntakesPage() {
  const router = useRouter();
  const intakes = useIntakes();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  const columns: DataTableColumn<IntakeListItem>[] = useMemo(
    () =>
      col.columns([
        col.accessor("name", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Intake" />,
          cell: ({ row }) => (
            <Link
              href={`/academy/intakes/${row.original.id}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {row.original.name}
            </Link>
          ),
        }),
        col.accessor((row) => row.edition.name, {
          id: "edition",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Edition" />,
        }),
        col.accessor((row) => row.location.name, {
          id: "location",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        }),
        col.accessor((row) => row.enrollmentOpensOn ?? "", {
          id: "window",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Applications" />,
          cell: ({ row }) =>
            row.original.enrollmentOpensOn || row.original.enrollmentClosesOn ? (
              `${formatCalendarDate(row.original.enrollmentOpensOn)} – ${formatCalendarDate(row.original.enrollmentClosesOn)}`
            ) : (
              <span className="text-muted-foreground">Dates not set</span>
            ),
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = INTAKE_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
      ]),
    [],
  );

  const term = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      intakes.data?.filter((i) =>
        term ? [i.name, i.slug, i.edition.name, i.location.name].some((v) => v.toLowerCase().includes(term)) : true,
      ),
    [intakes.data, term],
  );

  return (
    <Page>
      <PageHeader
        title="Intakes"
        description="Each intake takes applications for its programmes between its dates, once published. Published and closed intakes appear on the Academy website; drafts, suspended and cancelled ones don't."
        actions={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon data-icon="inline-start" />
            New intake
          </Button>
        }
      />
      <DataTable
        label="Intakes"
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        isLoading={intakes.isLoading}
        error={intakes.error}
        onRetry={() => intakes.refetch()}
        resetPageOn={term}
        empty={
          term
            ? { title: "No matching intakes", description: "Try a different name, edition or location." }
            : {
                title: "No intakes yet",
                description: "Create a draft intake, then add its programmes, fees and dates.",
              }
        }
        toolbar={() => (
          <DataTableToolbar>
            <DataTableSearch
              value={search}
              onChange={setSearch}
              label="Search intakes"
              placeholder="Search intakes"
              delayMs={0}
            />
          </DataTableToolbar>
        )}
      />
      <NewIntakeDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(intake) => router.push(`/academy/intakes/${intake.id}`)}
      />
    </Page>
  );
}
