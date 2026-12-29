import type { PaginationState } from "@tanstack/react-table";

/* One page of a list, and whether the API has another after it. */
export type ListPage<T> = { rows: T[]; hasNextPage: boolean };

/*
 * The API's lists take `limit` and `offset` and return only the rows, with no
 * total. Asking for one row more than the page shows tells whether there is a
 * next page.
 */
export function pageQuery({ pageIndex, pageSize }: PaginationState) {
  return { limit: pageSize + 1, offset: pageIndex * pageSize };
}

export function toPage<T>(rows: T[], { pageSize }: PaginationState): ListPage<T> {
  return { rows: rows.slice(0, pageSize), hasNextPage: rows.length > pageSize };
}
