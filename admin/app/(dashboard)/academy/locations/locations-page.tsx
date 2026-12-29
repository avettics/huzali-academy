"use client";

import { ArchiveIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { LocationDialog } from "@/components/academy/location-dialog";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableRowActions } from "@/components/data-table/row-actions";
import { DataTableSearch, DataTableToolbar } from "@/components/data-table/toolbar";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Page, PageHeader } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useLocations } from "@/lib/academy/queries";
import { RECORD_STATUS } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { Location } from "@/lib/api/types";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const col = dataTableColumns<Location>();

export function LocationsPage() {
  const { api } = useAdminContext();
  const locations = useLocations();
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Location | undefined>();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [archiving, setArchiving] = useState<Location | null>(null);

  const archive = useAdminMutation({
    mutationFn: (location: Location) =>
      unwrap(
        api.POST("/v1/admin/academy/locations/{locationId}/archive", { params: { path: { locationId: location.id } } }),
      ),
    invalidates: [RESOURCES.locations],
    success: (_, location) => `${location.name} archived.`,
  });

  const columns: DataTableColumn<Location>[] = useMemo(
    () =>
      col.columns([
        col.accessor("name", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
          cell: (c) => <span className="font-medium">{c.getValue()}</span>,
        }),
        col.accessor((row) => [row.area, row.city].filter(Boolean).join(", "), {
          id: "place",
          header: ({ column }) => <DataTableColumnHeader column={column} title="Area and city" />,
        }),
        col.accessor("timeZone", {
          header: "Time zone",
          enableSorting: false,
          cell: (c) => c.getValue().replace(/_/g, " "),
        }),
        col.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = RECORD_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
        col.display({
          id: "actions",
          enableHiding: false,
          cell: ({ row }) =>
            row.original.status === "active" ? (
              <div className="flex justify-end">
                <DataTableRowActions label={`Actions for ${row.original.name}`}>
                  <DropdownMenuItem
                    onClick={() => {
                      setEditing(row.original);
                      setDialogOpen(true);
                    }}
                  >
                    <PencilIcon />
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setArchiving(row.original)}>
                    <ArchiveIcon />
                    Archive
                  </DropdownMenuItem>
                </DataTableRowActions>
              </div>
            ) : null,
        }),
      ]),
    [],
  );

  const term = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      locations.data?.filter((l) =>
        term ? [l.name, l.area, l.city, l.slug].some((v) => v?.toLowerCase().includes(term)) : true,
      ),
    [locations.data, term],
  );

  return (
    <Page>
      <PageHeader
        title="Locations"
        description="Where training takes place. Archived locations stay on record but can't be used for new intakes."
        actions={
          <Button
            onClick={() => {
              setEditing(undefined);
              setDialogOpen(true);
            }}
          >
            <PlusIcon data-icon="inline-start" />
            New location
          </Button>
        }
      />
      <DataTable
        label="Locations"
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        isLoading={locations.isLoading}
        error={locations.error}
        onRetry={() => locations.refetch()}
        resetPageOn={term}
        empty={
          term
            ? { title: "No matching locations", description: "Try a different name or city." }
            : { title: "No locations yet", description: "Add the first place where training takes place." }
        }
        toolbar={() => (
          <DataTableToolbar>
            <DataTableSearch
              value={search}
              onChange={setSearch}
              label="Search locations"
              placeholder="Search by name or city"
              delayMs={0}
            />
          </DataTableToolbar>
        )}
      />
      <LocationDialog open={dialogOpen} onOpenChange={setDialogOpen} location={editing} />
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && setArchiving(null)}
        title={`Archive ${archiving?.name ?? "location"}?`}
        description="It stays on record for past intakes but can no longer be edited or used for new intakes. This can't be undone here. It's refused while a published or suspended intake uses the location."
        confirmLabel="Archive location"
        pendingLabel="Archiving…"
        destructive
        onConfirm={() => archive.mutateAsync(archiving!)}
      />
    </Page>
  );
}
