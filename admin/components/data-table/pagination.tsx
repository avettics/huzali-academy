"use client";

import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { PAGE_SIZES } from "@/hooks/use-list-state";

import type { RowData } from "@tanstack/react-table";

import type { DataTableInstance } from "./data-table";

export function DataTablePagination<T extends RowData>({
  table,
  pageSizes = PAGE_SIZES,
  isUpdating = false,
}: {
  table: DataTableInstance<T>;
  pageSizes?: number[];
  /* The next page is on its way: wait for it before moving again. */
  isUpdating?: boolean;
}) {
  const { pageIndex, pageSize } = table.state.pagination;
  // The API's lists don't say how many rows there are until the last page.
  const totalKnown = table.getPageCount() !== -1;
  const pageCount = Math.max(table.getPageCount(), 1);
  const rowCount = table.getRowCount();
  const shown = table.getRowModel().rows.length;
  const first = pageIndex * pageSize + 1;
  const last = first + shown - 1;

  return (
    <div className="flex flex-col-reverse items-center justify-between gap-3 text-sm sm:flex-row">
      <p className="text-muted-foreground" aria-live="polite">
        {shown === 0
          ? "No results"
          : totalKnown
            ? `Showing ${first}–${last} of ${rowCount}`
            : `Showing ${first}–${last}, more on the next page`}
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-2">
          <span id="rows-per-page" className="text-muted-foreground">
            Rows per page
          </span>
          <Select
            items={pageSizes.map((size) => ({ label: String(size), value: size }))}
            value={pageSize}
            onValueChange={(value) => table.setPageSize(Number(value))}
          >
            <SelectTrigger size="sm" className="w-20" aria-labelledby="rows-per-page">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {pageSizes.map((size) => (
                  <SelectItem key={size} value={size}>
                    {size}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <span className="tabular-nums">
          Page {pageIndex + 1}
          {totalKnown && ` of ${Math.max(pageCount, pageIndex + 1)}`}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            className="hidden md:inline-flex"
            aria-label="First page"
            onClick={() => table.setPageIndex(0)}
            disabled={isUpdating || !table.getCanPreviousPage()}
          >
            <ChevronsLeftIcon />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Previous page"
            onClick={() => table.previousPage()}
            disabled={isUpdating || !table.getCanPreviousPage()}
          >
            <ChevronLeftIcon />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Next page"
            onClick={() => table.nextPage()}
            disabled={isUpdating || !table.getCanNextPage()}
          >
            <ChevronRightIcon />
          </Button>
          {totalKnown && (
            <Button
              variant="outline"
              size="icon-sm"
              className="hidden md:inline-flex"
              aria-label="Last page"
              onClick={() => table.setPageIndex(pageCount - 1)}
              disabled={isUpdating || !table.getCanNextPage()}
            >
              <ChevronsRightIcon />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
