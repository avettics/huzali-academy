"use client";

import { ArrowRightCircleIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { EditionDialog } from "@/components/academy/edition-dialog";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableRowActions } from "@/components/data-table/row-actions";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useEditions } from "@/lib/academy/queries";
import { EDITION_STATUS, EDITION_TRANSITIONS } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { Edition } from "@/lib/api/types";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

type EditionStatus = Edition["status"];
type StatusChange = { edition: Edition; to: Exclude<EditionStatus, "planned"> };

const ACTION_LABEL: Record<StatusChange["to"], string> = {
  active: "Mark as active",
  completed: "Mark as completed",
  archived: "Archive",
};
const CONFIRM_TEXT: Record<StatusChange["to"], string> = {
  active: "Its intakes can be published while the edition is active.",
  completed: "Use this once the edition's training has ended. Completed editions can only be archived afterwards.",
  archived: "Archived editions can't be edited or used for new intakes. This can't be undone.",
};

const col = dataTableColumns<Edition>();

export function EditionsPage() {
  const { api } = useAdminContext();
  const editions = useEditions();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Edition | undefined>();
  const [change, setChange] = useState<StatusChange | null>(null);

  const setStatus = useAdminMutation({
    mutationFn: ({ edition, to }: StatusChange) =>
      unwrap(
        api.POST("/v1/admin/academy/editions/{editionId}/status", {
          params: { path: { editionId: edition.id } },
          body: { status: to },
        }),
      ),
    invalidates: [RESOURCES.editions, RESOURCES.intakes],
    success: (_, { edition, to }) => `${edition.name} is now ${EDITION_STATUS[to].label.toLowerCase()}.`,
  });

  const columns: DataTableColumn<Edition>[] = useMemo(
    () =>
      col.columns([
        col.accessor("sequence", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="No." />,
          cell: ({ row }) => <span className="tabular-nums">{row.original.sequence}</span>,
        }),
        col.accessor("name", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
          cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
        }),
        col.accessor("slug", {
          header: "Slug",
          enableSorting: false,
          cell: ({ row }) => <span className="font-mono text-xs">{row.original.slug}</span>,
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = EDITION_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
        col.display({
          id: "actions",
          enableHiding: false,
          cell: ({ row }) => {
            const edition = row.original;
            const next = EDITION_TRANSITIONS[edition.status] as StatusChange["to"][];
            if (edition.status === "archived") return null;
            return (
              <div className="flex justify-end">
                <DataTableRowActions label={`Actions for ${edition.name}`}>
                  <DropdownMenuItem
                    onClick={() => {
                      setEditing(edition);
                      setDialogOpen(true);
                    }}
                  >
                    <PencilIcon />
                    Edit
                  </DropdownMenuItem>
                  {next.map((to) => (
                    <DropdownMenuItem key={to} onClick={() => setChange({ edition, to })}>
                      <ArrowRightCircleIcon />
                      {ACTION_LABEL[to]}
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

  return (
    <Page>
      <PageHeader
        title="Editions"
        description="Academy seasons. Each intake belongs to an edition, and can be published only while its edition is planned or active."
        actions={
          <Button
            onClick={() => {
              setEditing(undefined);
              setDialogOpen(true);
            }}
          >
            <PlusIcon data-icon="inline-start" />
            New edition
          </Button>
        }
      />
      <DataTable
        label="Editions"
        columns={columns}
        data={editions.data}
        getRowId={(row) => row.id}
        isLoading={editions.isLoading}
        error={editions.error}
        onRetry={() => editions.refetch()}
        empty={{ title: "No editions yet", description: "Create the edition your next intakes belong to." }}
      />
      <EditionDialog open={dialogOpen} onOpenChange={setDialogOpen} edition={editing} />
      <ConfirmDialog
        open={change !== null}
        onOpenChange={(open) => !open && setChange(null)}
        title={change ? `${ACTION_LABEL[change.to]}: ${change.edition.name}?` : ""}
        description={change ? CONFIRM_TEXT[change.to] : ""}
        confirmLabel={change ? ACTION_LABEL[change.to] : "Confirm"}
        pendingLabel="Saving…"
        destructive={change?.to === "archived"}
        onConfirm={() => setStatus.mutateAsync(change!)}
      />
    </Page>
  );
}
