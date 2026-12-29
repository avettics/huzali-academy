"use client";

import type { PaginationState, Updater } from "@tanstack/react-table";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

export const PAGE_SIZES = [10, 20, 50, 100];
const DEFAULT_PAGE_SIZE = 20;

/* Each filter's allowed values; the first is the default and is left out of the address. */
type Filters = Record<string, readonly [string, ...string[]]>;
type Chosen<F extends Filters> = { [K in keyof F]: F[K][number] };

/*
 * The filters, page and page size of a list whose pages come from the API,
 * kept in the address (?status=new&page=2) so they survive a reload, the Back
 * button and being shared. Changing a filter or the search returns to page 1.
 *
 * The search text stays out of the address on purpose: it is usually an
 * applicant's name, email or phone number, and addresses end up in browser
 * history and server logs.
 *
 * Uses useSearchParams, so the page renders it inside <Suspense>.
 */
export function useListState<const F extends Filters>(filters: F) {
  const params = useSearchParams();
  const [search, setSearchText] = useState("");

  const chosen = {} as Chosen<F>;
  for (const key of Object.keys(filters) as (keyof F & string)[]) {
    const value = params.get(key);
    chosen[key] = value !== null && filters[key].includes(value) ? value : filters[key][0];
  }

  const page = Number(params.get("page"));
  const size = Number(params.get("size"));
  const pageIndex = Number.isInteger(page) && page > 1 ? page - 1 : 0;
  const pageSize = PAGE_SIZES.includes(size) ? size : DEFAULT_PAGE_SIZE;
  const pagination: PaginationState = useMemo(() => ({ pageIndex, pageSize }), [pageIndex, pageSize]);

  const setFilter = useCallback(
    <K extends keyof F & string>(key: K, value: Chosen<F>[K]) =>
      updateAddress({ [key]: value === filters[key][0] ? null : value, page: null }),
    [filters],
  );

  const setSearch = useCallback((value: string) => {
    setSearchText(value);
    updateAddress({ page: null });
  }, []);

  const onPaginationChange = useCallback(
    (updater: Updater<PaginationState>) => {
      const next = typeof updater === "function" ? updater(pagination) : updater;
      // Another page size starts again from the first page.
      const index = next.pageSize === pagination.pageSize ? next.pageIndex : 0;
      updateAddress({
        page: index > 0 ? String(index + 1) : null,
        size: next.pageSize === DEFAULT_PAGE_SIZE ? null : String(next.pageSize),
      });
    },
    [pagination],
  );

  return { filters: chosen, setFilter, search, setSearch, pagination, onPaginationChange };
}

/* Next.js keeps useSearchParams in step with replaceState, without a request to the server. */
function updateAddress(changes: Record<string, string | null>) {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const query = params.toString();
  if (query === window.location.search.replace(/^\?/, "")) return;
  window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
}
