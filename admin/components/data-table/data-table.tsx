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

import { StaleNotice } from "@/components/shared/stale-notice";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { DataTablePagination } from "./pagination";

/*
 * The administration table: shadcn Table + TanStack Table v9.
 *
 * Features are deliberately limited to sorting, pagination and column
 * visibility. There is no row selection and no bulk action: every change
 * to an application, payment or enrollment is made one record at a time
 * from its detail page, with confirmation.
 *
 * Client mode (default): for lists the API returns whole. The table sorts and
 * paginates `data` itself.
 * Server mode (`server`): for lists the API returns a page at a time. Pass
 * that page and the pagination state (useListState keeps it in the address).
 * Columns can't be sorted unless the API sorts them (`onSortingChange`):
 * sorting one page would be misleading.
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
  /* The total, when the API gives one. Otherwise say whether there is a next page. */
  rowCount?: number;
  hasNextPage?: boolean;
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
  /* The rows shown are the previous page or filter while the next loads. */
  isUpdating?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: { title: string; description?: string };
  server?: ServerTableState;
  /* Client mode: return to the first page when this changes (the search text, say). */
  resetPageOn?: string;
  pageSizes?: number[];
  /* Rendered above the table (search, filters, view options); receives the table for column visibility. */
  toolbar?: (table: ReturnType<typeof useDataTable<T>>) => React.ReactNode;
};

/* One stable array while there is no data: a new one each render would recompute the table. */
const NO_ROWS: never[] = [];

/* The total when it is known: given by the API, or because this is the last page. */
function serverRowCount(server: ServerTableState, rowsOnPage: number): number | undefined {
  if (server.rowCount !== undefined) return server.rowCount;
  if (server.hasNextPage) return undefined;
  return server.pagination.pageIndex * server.pagination.pageSize + rowsOnPage;
}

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
  const data = props.data ?? NO_ROWS;
  const rowCount = server ? serverRowCount(server, data.length) : undefined;
  return useTable({
    features: dataTableFeatures,
    data,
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
    rowCount,
    // -1: more pages follow, but the API doesn't say how many.
    pageCount: server && rowCount === undefined ? -1 : undefined,
    // A background refresh must not send anyone back to page 1 (see resetPageOn).
    autoResetPageIndex: false,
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
  isUpdating = false,
  error,
  onRetry,
  empty = { title: "No records", description: "There’s nothing to show here yet." },
  server,
  resetPageOn = "",
  pageSizes,
  toolbar,
}: DataTableProps<T>) {
  const [clientSorting, setClientSorting] = useState<SortingState>([]);
  const [clientPagination, setClientPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 20 });
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});

  const [resetFor, setResetFor] = useState(resetPageOn);
  if (resetFor !== resetPageOn) {
    setResetFor(resetPageOn);
    setClientPagination((current) => ({ ...current, pageIndex: 0 }));
  }
  // If rows disappear from under the last page, show the page that is now last.
  const lastPage = Math.max(0, Math.ceil((data?.length ?? 0) / clientPagination.pageSize) - 1);
  const shownPagination =
    data && clientPagination.pageIndex > lastPage ? { ...clientPagination, pageIndex: lastPage } : clientPagination;

  const table = useDataTable<T>({
    columns,
    data,
    getRowId,
    server,
    clientSorting,
    setClientSorting,
    clientPagination: shownPagination,
    setClientPagination,
    columnVisibility,
    setColumnVisibility,
  });

  const visibleColumnCount = table.getVisibleLeafColumns().length || columns.length;
  const rows = table.getRowModel().rows;
  const showSkeleton = isLoading && !data;
  const beyondLastPage = Boolean(server) && rows.length === 0 && (server?.pagination.pageIndex ?? 0) > 0;

  return (
    <div className="flex flex-col gap-3">
      {toolbar?.(table)}
      {onRetry && <StaleNotice query={{ data, error, isFetching: isLoading, refetch: onRetry }} />}
      <div className="overflow-hidden rounded-lg border">
        <Table aria-label={label} aria-busy={isLoading || isUpdating || undefined}>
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
                    {header.isPlaceholder ? null : header.column.id === "actions" ? (
                      <span className="sr-only">Actions</span>
                    ) : (
                      <FlexRender header={header} />
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody className={isUpdating ? "opacity-60 transition-opacity" : undefined}>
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
                    error={error}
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
            ) : beyondLastPage ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumnCount} className="p-0">
                  <EmptyState
                    className="rounded-none border-0"
                    title="Nothing on this page"
                    description="The list is shorter than it was."
                    action={
                      <Button variant="outline" onClick={() => table.setPageIndex(0)}>
                        Go to the first page
                      </Button>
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
      {!showSkeleton && !(error && !data) && (
        <DataTablePagination table={table} pageSizes={pageSizes} isUpdating={isUpdating} />
      )}
    </div>
  );
}

export type DataTableInstance<T extends RowData> = ReturnType<typeof useDataTable<T>>;
