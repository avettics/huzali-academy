"use client";

import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { ProgrammeDialog } from "@/components/academy/programme-dialogs";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { useProgrammes } from "@/lib/academy/queries";
import { RECORD_STATUS } from "@/lib/academy/status";
import type { Programme } from "@/lib/api/types";

const col = dataTableColumns<Programme>();

export function ProgrammesPage() {
  const router = useRouter();
  const programmes = useProgrammes();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  const columns: DataTableColumn<Programme>[] = useMemo(
    () =>
      col.columns([
        col.accessor("name", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
          cell: ({ row }) => (
            <Link
              href={`/academy/programmes/${row.original.id}`}
              className="font-medium underline-offset-4 hover:underline"
            >
              {row.original.name}
            </Link>
          ),
        }),
        col.accessor("summary", {
          header: "Summary",
          enableSorting: false,
          cell: ({ row }) => <span className="line-clamp-2 text-muted-foreground">{row.original.summary ?? "—"}</span>,
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = RECORD_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
      ]),
    [],
  );

  const term = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      programmes.data?.filter((p) =>
        term ? [p.name, p.slug, p.summary].some((v) => v?.toLowerCase().includes(term)) : true,
      ),
    [programmes.data, term],
  );

  return (
    <Page>
      <PageHeader
        title="Programmes"
        description="Courses the Academy teaches, with their curriculum. Offer a programme in an intake to accept applications for it."
        actions={
          <Button onClick={() => setCreating(true)}>
            <PlusIcon data-icon="inline-start" />
            New programme
          </Button>
        }
      />
      <DataTable
        label="Programmes"
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        isLoading={programmes.isLoading}
        error={programmes.error}
        onRetry={() => programmes.refetch()}
        resetPageOn={term}
        empty={
          term
            ? { title: "No matching programmes", description: "Try a different name." }
            : { title: "No programmes yet", description: "Create the first programme the Academy teaches." }
        }
        toolbar={() => (
          <DataTableToolbar>
            <DataTableSearch
              value={search}
              onChange={setSearch}
              label="Search programmes"
              placeholder="Search by name"
              delayMs={0}
            />
          </DataTableToolbar>
        )}
      />
      <ProgrammeDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={(programme) => router.push(`/academy/programmes/${programme.id}`)}
      />
    </Page>
  );
}
