import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { ApiError } from "@/lib/api/errors";

/* Fixture rows only. */
type Row = { id: string; reference: string; name: string; amount: number };
const rows: Row[] = Array.from({ length: 25 }, (_, i) => ({
  id: String(i + 1),
  reference: `REF-${String(i + 1).padStart(3, "0")}`,
  name: `Applicant ${String.fromCharCode(65 + (i % 26))}`,
  amount: (i * 37) % 100,
}));

const col = dataTableColumns<Row>();
const columns: DataTableColumn<Row>[] = col.columns([
  col.accessor("reference", { header: "Reference", enableSorting: false, enableHiding: false }),
  col.accessor("name", { header: ({ column }) => <DataTableColumnHeader column={column} title="Name" /> }),
  col.accessor("amount", { header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" /> }),
]);

const bodyRows = () => within(screen.getAllByRole("rowgroup")[1]).getAllByRole("row");

describe("DataTable (client mode)", () => {
  it("renders an accessible table with the first page", () => {
    render(<DataTable label="Fixture records" columns={columns} data={rows} getRowId={(r) => r.id} />);
    expect(screen.getByRole("table", { name: "Fixture records" })).toBeTruthy();
    expect(bodyRows()).toHaveLength(20);
    expect(screen.getByText("Showing 1–20 of 25")).toBeTruthy();
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
  });

  it("paginates", () => {
    render(<DataTable label="Fixture records" columns={columns} data={rows} getRowId={(r) => r.id} />);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(bodyRows()).toHaveLength(5);
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("sorts with an accessible header and updates aria-sort", () => {
    render(<DataTable label="Fixture records" columns={columns} data={rows} getRowId={(r) => r.id} />);
    const header = screen.getByRole("columnheader", { name: /Amount/ });
    expect(header.getAttribute("aria-sort")).toBe("none");
    fireEvent.click(within(header).getByRole("button"));
    expect(header.getAttribute("aria-sort")).toBe("ascending");
    expect(within(bodyRows()[0]).getAllByRole("cell")[2].textContent).toBe("0");
    fireEvent.click(within(header).getByRole("button"));
    expect(header.getAttribute("aria-sort")).toBe("descending");
    expect(within(bodyRows()[0]).getAllByRole("cell")[2].textContent).toBe(
      String(Math.max(...rows.map((r) => r.amount))),
    );
    expect(screen.getByRole("columnheader", { name: "Reference" }).hasAttribute("aria-sort")).toBe(false);
  });

  it("has no row selection checkboxes or bulk actions", () => {
    render(<DataTable label="Fixture records" columns={columns} data={rows} getRowId={(r) => r.id} />);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("shows loading, empty and error states", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <DataTable label="T" columns={columns} data={undefined} isLoading getRowId={(r) => r.id} />,
    );
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText(/Showing/)).toBeNull();

    rerender(
      <DataTable
        label="T"
        columns={columns}
        data={[]}
        getRowId={(r) => r.id}
        empty={{ title: "No applications yet" }}
      />,
    );
    expect(screen.getByText("No applications yet")).toBeTruthy();

    const error = new ApiError({
      status: 503,
      code: "unavailable",
      message: "The Huzali service is unavailable.",
      requestId: "req-7",
    });
    rerender(
      <DataTable label="T" columns={columns} data={undefined} error={error} onRetry={onRetry} getRowId={(r) => r.id} />,
    );
    expect(screen.getByText("The Huzali service is unavailable.")).toBeTruthy();
    expect(screen.getByText("req-7")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("DataTable (server mode)", () => {
  it("shows the server's page as given and reports page and sort changes", () => {
    const onPaginationChange = vi.fn();
    const onSortingChange = vi.fn();
    render(
      <DataTable
        label="Server records"
        columns={columns}
        data={rows.slice(0, 10)}
        getRowId={(r) => r.id}
        server={{
          rowCount: 135,
          pagination: { pageIndex: 0, pageSize: 10 },
          onPaginationChange,
          sorting: [],
          onSortingChange,
        }}
      />,
    );
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByText("Showing 1–10 of 135")).toBeTruthy();
    expect(screen.getByText("Page 1 of 14")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(onPaginationChange).toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("columnheader", { name: /Name/ })).getByRole("button"));
    expect(onSortingChange).toHaveBeenCalled();
    // The rows are not re-sorted locally in server mode.
    expect(within(bodyRows()[0]).getAllByRole("cell")[0].textContent).toBe("REF-001");
  });
});

describe("DataTable (pages from the API)", () => {
  const server = (over: object = {}) => ({
    pagination: { pageIndex: 1, pageSize: 20 },
    onPaginationChange: vi.fn(),
    hasNextPage: true,
    ...over,
  });
  const table = (props: Partial<React.ComponentProps<typeof DataTable<Row>>>) => (
    <DataTable label="Fixture records" columns={columns} data={rows.slice(0, 20)} getRowId={(r) => r.id} {...props} />
  );
  const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;

  it("doesn't invent a total it doesn't know", () => {
    render(table({ server: server() }));
    expect(screen.getByText("Showing 21–40, more on the next page")).toBeTruthy();
    expect(screen.getByText("Page 2")).toBeTruthy();
    expect(button("Last page")).toBeNull();
    expect(button("Next page")!.disabled).toBe(false);
  });

  it("knows the total on the last page, and stops there", () => {
    render(table({ server: server({ hasNextPage: false }), data: rows.slice(20) }));
    expect(screen.getByText("Showing 21–25 of 25")).toBeTruthy();
    expect(button("Next page")!.disabled).toBe(true);
  });

  it("offers no sorting: only one page is here", () => {
    render(table({ server: server() }));
    expect(screen.queryByRole("button", { name: /Amount|Name/ })).toBeNull();
  });

  it("waits for the next page before moving again", () => {
    render(table({ server: server(), isUpdating: true }));
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
    expect(button("Next page")!.disabled).toBe(true);
    expect(button("Previous page")!.disabled).toBe(true);
  });
});

describe("DataTable while things change", () => {
  const table = (data: Row[], props: object = {}) => (
    <DataTable label="Fixture records" columns={columns} data={data} getRowId={(r) => r.id} {...props} />
  );

  it("stays on its page when the rows are refreshed, and leaves a page that no longer exists", () => {
    const { rerender } = render(table(rows));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    rerender(table([...rows]));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    rerender(table(rows.slice(0, 3)));
    expect(screen.getByText("Showing 1–3 of 3")).toBeTruthy();
  });

  it("keeps the rows and says they may be old when only a refresh failed", () => {
    const error = new ApiError({ status: 503, code: "unavailable", message: "down" });
    render(table(rows, { error, onRetry: vi.fn() }));
    expect(bodyRows()).toHaveLength(20);
    expect(screen.getByText("This may be out of date")).toBeTruthy();
  });
});
