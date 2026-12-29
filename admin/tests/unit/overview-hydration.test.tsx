import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

import { useOverview } from "@/lib/dashboard/queries";
import { adminKeys, RESOURCES } from "@/lib/query/keys";

vi.mock("@/providers/admin-providers", () => ({
  useAdminContext: () => ({ api: { GET: () => new Promise(() => {}) }, identity: { adminUserId: "a" } }),
}));

function Overview() {
  const { data } = useOverview();
  return data ? <h2>Needs attention</h2> : <p>Loading</p>;
}
const page = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <Overview />
  </QueryClientProvider>
);

it("the overview hydrates as the server rendered it, even when the notifications already have the data", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(page(new QueryClient()));
  expect(container.textContent).toBe("Loading");

  const client = new QueryClient();
  client.setQueryData(adminKeys("a").resource(RESOURCES.overview), {});
  const onRecoverableError = vi.fn();
  const root = await act(async () => hydrateRoot(container, page(client), { onRecoverableError }));
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Needs attention" })).toBeTruthy();
  act(() => root.unmount());
  container.remove();
});
