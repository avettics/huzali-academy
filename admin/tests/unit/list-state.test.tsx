import { act, renderHook } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useListState } from "@/hooks/use-list-state";
import { pageQuery, toPage } from "@/lib/query/paged";

/* As in Next.js: useSearchParams follows history.replaceState. */
const listeners = new Set<() => void>();
vi.mock("next/navigation", () => ({
  useSearchParams: () => {
    const search = useSyncExternalStore(
      (notify) => {
        listeners.add(notify);
        return () => listeners.delete(notify);
      },
      () => window.location.search,
    );
    return new URLSearchParams(search);
  },
}));

const FILTERS = { status: ["all", "new", "closed"] } as const;
const at = (search: string) => window.history.pushState(null, "", `/list${search}`);

describe("useListState", () => {
  beforeEach(() => {
    at("");
    const original = History.prototype.replaceState;
    vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
      original.apply(window.history, args);
      listeners.forEach((notify) => notify());
    });
  });

  it("reads the filter, page and size from the address", () => {
    at("?status=new&page=3&size=50");
    const { result } = renderHook(() => useListState(FILTERS));
    expect(result.current.filters.status).toBe("new");
    expect(result.current.pagination).toEqual({ pageIndex: 2, pageSize: 50 });
  });

  it.each(["?status=x&page=0&size=7", "?page=-1", "?page=1.5&size=99999", "?page=abc"])("ignores %s", (search) => {
    at(search);
    const { result } = renderHook(() => useListState(FILTERS));
    expect(result.current.filters.status).toBe("all");
    expect(result.current.pagination).toEqual({ pageIndex: 0, pageSize: 20 });
  });

  it("goes back to page 1 when the filter, the search or the page size changes", () => {
    at("?page=4&intake=abc");
    const { result } = renderHook(() => useListState(FILTERS));
    act(() => result.current.setFilter("status", "new"));
    expect(window.location.search).toBe("?intake=abc&status=new");

    act(() => result.current.onPaginationChange({ pageIndex: 2, pageSize: 20 }));
    expect(result.current.pagination.pageIndex).toBe(2);
    act(() => result.current.setSearch("someone"));
    expect(result.current.pagination.pageIndex).toBe(0);

    act(() => result.current.onPaginationChange({ pageIndex: 2, pageSize: 20 }));
    act(() => result.current.onPaginationChange({ pageIndex: 2, pageSize: 50 }));
    expect(result.current.pagination).toEqual({ pageIndex: 0, pageSize: 50 });
  });

  it("keeps the search text out of the address, and defaults too", () => {
    const { result } = renderHook(() => useListState(FILTERS));
    act(() => result.current.setSearch("+254 700 000 000"));
    act(() => result.current.setFilter("status", "closed"));
    act(() => result.current.setFilter("status", "all"));
    expect(result.current.search).toBe("+254 700 000 000");
    expect(window.location.search).toBe("");
  });
});

describe("paged lists", () => {
  it("asks for one row more than it shows, to learn whether another page follows", () => {
    const page = { pageIndex: 2, pageSize: 3 };
    expect(pageQuery(page)).toEqual({ limit: 4, offset: 6 });
    expect(toPage([1, 2, 3, 4], page)).toEqual({ rows: [1, 2, 3], hasNextPage: true });
    expect(toPage([1, 2, 3], page)).toEqual({ rows: [1, 2, 3], hasNextPage: false });
    expect(toPage([], page)).toEqual({ rows: [], hasNextPage: false });
  });
});
