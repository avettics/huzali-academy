"use client";

import {
  columnVisibilityFeature,
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  FlexRender,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnVisibilityState,
  type OnChangeFn,
  type PaginationState,
  type RowData,
  type SortingState,
} from "@tanstack/react-table";
import { useState } from "react";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isApiError } from "@/lib/api/errors";

import { DataTablePagination } from "./pagination";

/*
 * The administration table: shadcn Table + TanStack Table v9.
 *
 * Features are deliberately limited to sorting, pagination and column
 * visibility. There is no row selection and no bulk action: every change
 * to an application, payment or enrollment is made one record at a time
 * from its detail page, with confirmation.
 *
 * Client mode (default): the table sorts and paginates `data` itself.
 * Server mode (`server`): the API does it; pass the page from the API, the
 * total row count, and controlled sorting/pagination state (usually kept
 * in the URL so filters survive reloads and can be shared).
 */
export const dataTableFeatures = tableFeatures({
  columnVisibilityFeature,
  rowPaginationFeature,
  rowSortingFeature,
  paginatedRowModel: createPaginatedRowModel(),
  sortedRowModel: createSortedRowModel(),
});

export type DataTableFeatures = typeof dataTableFeatures;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DataTableColumn<T extends RowData> = ColumnDef<DataTableFeatures, T, any>;
export const dataTableColumns = <T extends RowData>() => createColumnHelper<DataTableFeatures, T>();

export type ServerTableState = {
  rowCount: number;
  pagination: PaginationState;
  onPaginationChange: OnChangeFn<PaginationState>;
  sorting?: SortingState;
  onSortingChange?: OnChangeFn<SortingState>;
};

export type DataTableProps<T extends RowData> = {
  /* Accessible name of the table, e.g. "Applications". */
  label: string;
  columns: DataTableColumn<T>[];
  data: T[] | undefined;
  getRowId: (row: T) => string;
  isLoading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: { title: string; description?: string };
  server?: ServerTableState;
  pageSizes?: number[];
  /* Rendered above the table (search, filters, view options); receives the table for column visibility. */
  toolbar?: (table: ReturnType<typeof useDataTable<T>>) => React.ReactNode;
};

function useDataTable<T extends RowData>(
  props: Pick<DataTableProps<T>, "columns" | "data" | "getRowId" | "server"> & {
    clientSorting: SortingState;
    setClientSorting: OnChangeFn<SortingState>;
    clientPagination: PaginationState;
    setClientPagination: OnChangeFn<PaginationState>;
    columnVisibility: ColumnVisibilityState;
    setColumnVisibility: OnChangeFn<ColumnVisibilityState>;
  },
) {
  const { server } = props;
  return useTable({
    features: dataTableFeatures,
    data: props.data ?? [],
    columns: props.columns,
    getRowId: props.getRowId,
    state: {
      sorting: server ? (server.sorting ?? []) : props.clientSorting,
      pagination: server ? server.pagination : props.clientPagination,
      columnVisibility: props.columnVisibility,
    },
    onSortingChange: server ? server.onSortingChange : props.setClientSorting,
    onPaginationChange: server ? server.onPaginationChange : props.setClientPagination,
    onColumnVisibilityChange: props.setColumnVisibility,
    enableSorting: server ? Boolean(server.onSortingChange) : true,
    manualPagination: Boolean(server),
    manualSorting: Boolean(server),
    rowCount: server?.rowCount,
    enableMultiSort: false,
    sortDescFirst: false,
  });
}

export function DataTable<T extends RowData>({
  label,
  columns,
  data,
  getRowId,
  isLoading = false,
  error,
  onRetry,
  empty = { title: "No records", description: "There’s nothing to show here yet." },
  server,
  pageSizes,
  toolbar,
}: DataTableProps<T>) {
  const [clientSorting, setClientSorting] = useState<SortingState>([]);
  const [clientPagination, setClientPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 20 });
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});

  const table = useDataTable<T>({
    columns,
    data,
    getRowId,
    server,
    clientSorting,
    setClientSorting,
    clientPagination,
    setClientPagination,
    columnVisibility,
    setColumnVisibility,
  });

  const visibleColumnCount = table.getVisibleLeafColumns().length || columns.length;
  const rows = table.getRowModel().rows;
  const showSkeleton = isLoading && !data;

  return (
    <div className="flex flex-col gap-3">
      {toolbar?.(table)}
      <div className="overflow-hidden rounded-lg border">
        <Table aria-label={label} aria-busy={isLoading || undefined}>
          <TableHeader className="bg-muted/50">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    colSpan={header.colSpan}
                    aria-sort={
                      header.column.getIsSorted() === "asc"
                        ? "ascending"
                        : header.column.getIsSorted() === "desc"
                          ? "descending"
                          : header.column.getCanSort()
                            ? "none"
                            : undefined
                    }
                  >
                    {header.isPlaceholder ? null : <FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {showSkeleton ? (
              Array.from({ length: 5 }, (_, i) => (
                <TableRow key={`skeleton-${i}`} aria-hidden>
                  {Array.from({ length: visibleColumnCount }, (_, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-5 w-full max-w-40" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : error && !data ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumnCount} className="p-0">
                  <ErrorState
                    className="rounded-none border-0"
                    description={isApiError(error) ? error.message : undefined}
                    requestId={isApiError(error) ? error.requestId : undefined}
                    action={
                      onRetry && (
                        <Button variant="outline" onClick={onRetry}>
                          Try again
                        </Button>
                      )
                    }
                  />
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumnCount} className="p-0">
                  <EmptyState className="rounded-none border-0" title={empty.title} description={empty.description} />
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      <FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {!showSkeleton && !(error && !data) && <DataTablePagination table={table} pageSizes={pageSizes} />}
    </div>
  );
}

export type DataTableInstance<T extends RowData> = ReturnType<typeof useDataTable<T>>;
