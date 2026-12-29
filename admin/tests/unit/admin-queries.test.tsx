import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePermissionSync } from "@/hooks/use-permission-sync";
import { useIntakeName } from "@/hooks/use-intake-name";
import { useApplications } from "@/lib/academy/queries";
import { ApiError } from "@/lib/api/errors";
import type { AdminIdentity } from "@/lib/permissions/permissions";
import { adminKeys, RESOURCES } from "@/lib/query/keys";
import { mayBeOutOfDate, useAdminMutation } from "@/lib/query/mutations";
import { AdminProviders } from "@/providers/admin-providers";

import { fixtureIdentity, jsonResponse } from "./fixtures";

/* Queries and changes against a fetch we control: what is requested, refreshed and dropped. */
const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  clerk: { signOut: vi.fn(), session: { user: { id: "user_a" }, getToken: async () => "token" } },
  success: vi.fn(),
  error: vi.fn(),
  auth: { userId: "user_a", isLoaded: true },
}));
vi.mock("@clerk/nextjs", () => ({ useAuth: () => mocks.auth, useClerk: () => mocks.clerk }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
const requested = () => fetchMock.mock.calls.map(([request]) => new URL(request.url));

function renderAs<T>(identity: AdminIdentity, hook: () => T) {
  const who = { identity };
  const view = renderHook(() => ({ value: hook(), client: useQueryClient() }), {
    wrapper: ({ children }) => (
      <AdminProviders identity={who.identity} clerkUserId="user_a">
        {children}
      </AdminProviders>
    ),
  });
  return { ...view, become: (next: AdminIdentity) => ((who.identity = next), view.rerender()) };
}

const api = (status: number) => new ApiError({ status, code: "x", message: "From the API." });
const page = { pageIndex: 0, pageSize: 20 };

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => jsonResponse({ data: [] }));
  vi.stubGlobal("fetch", fetchMock);
  mocks.refresh.mockClear();
  mocks.success.mockClear();
  mocks.error.mockClear();
});

describe("lists from the API", () => {
  it("send the filter and page, and keep each combination apart", async () => {
    const { result } = renderAs(fixtureIdentity(["academy.applications.read"]), () =>
      useApplications({ status: ["submitted"], search: "ann" }, { pageIndex: 1, pageSize: 20 }),
    );
    await waitFor(() => expect(result.current.value.isSuccess).toBe(true));
    const { searchParams } = requested().find((url) => url.pathname.endsWith("/applications"))!;
    expect(Object.fromEntries(searchParams)).toMatchObject({
      status: "submitted",
      search: "ann",
      limit: "21",
      offset: "20",
    });
  });

  it("look up an intake's name only when needed and only with permission", async () => {
    renderAs(fixtureIdentity(["academy.applications.read"]), () => useIntakeName("intake-1", undefined));
    renderAs(fixtureIdentity(["academy.intakes.manage"]), () => useIntakeName("intake-1", { name: "Known" }));
    renderAs(fixtureIdentity(["academy.intakes.manage"]), () => useIntakeName(undefined, undefined));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(requested().filter((url) => url.pathname.endsWith("/intakes"))).toHaveLength(0);
    renderAs(fixtureIdentity(["academy.intakes.manage"]), () => useIntakeName("intake-1", undefined));
    await waitFor(() => expect(requested().filter((url) => url.pathname.endsWith("/intakes"))).toHaveLength(1));
  });
});

describe("useAdminMutation", () => {
  const identity = fixtureIdentity(["academy.applications.read"]);
  const keys = adminKeys(identity.adminUserId);

  function setup(mutationFn: () => Promise<string>, failure?: string) {
    const view = renderAs(identity, () =>
      useAdminMutation({ mutationFn, invalidates: [RESOURCES.applications], success: "Saved.", failure }),
    );
    const { client } = view.result.current;
    for (const resource of [RESOURCES.applications, RESOURCES.overview, RESOURCES.audit, RESOURCES.intakes]) {
      client.setQueryData(keys.list(resource), []);
    }
    const stale = () =>
      client
        .getQueryCache()
        .getAll()
        .filter((query) => query.state.isInvalidated)
        .map((query) => query.queryKey[2]);
    return { ...view, stale };
  }

  it("refreshes what it names, the audit log and the overview, and nothing else", async () => {
    const { result, stale } = setup(async () => "ok");
    await act(() => result.current.value.mutateAsync(undefined));
    expect(stale().sort()).toEqual(["applications", "audit", "overview"]);
    expect(mocks.success).toHaveBeenCalledWith("Saved.");
  });

  it.each([
    [404, true],
    [409, true],
    [500, true],
    [0, true],
    [400, false],
    [403, false],
  ])("after a %i, refetches the records it named: %s", async (status, refetches) => {
    const { result, stale } = setup(() => Promise.reject(api(status)));
    await act(() => result.current.value.mutateAsync(undefined).catch(() => undefined));
    expect(stale().includes("applications")).toBe(refetches);
    expect(mayBeOutOfDate(api(status))).toBe(refetches);
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it("shows a failure only when asked to, preferring the API's words", async () => {
    const quiet = setup(() => Promise.reject(api(409)));
    await act(() => quiet.result.current.value.mutateAsync(undefined).catch(() => undefined));
    expect(mocks.error).not.toHaveBeenCalled();
    const spoken = setup(() => Promise.reject(api(409)), "It failed.");
    await act(() => spoken.result.current.value.mutateAsync(undefined).catch(() => undefined));
    expect(mocks.error).toHaveBeenLastCalledWith("From the API.");
    const other = setup(() => Promise.reject(new Error("internal detail")), "It failed.");
    await act(() => other.result.current.value.mutateAsync(undefined).catch(() => undefined));
    expect(mocks.error).toHaveBeenLastCalledWith("It failed.");
  });
});

describe("usePermissionSync", () => {
  const before = fixtureIdentity(["academy.applications.read", "platform.enquiries.manage"]);
  const keys = adminKeys(before.adminUserId);

  it("drops data fetched under the old permissions as soon as the server reports new ones", async () => {
    const view = renderAs(before, () => usePermissionSync());
    const { client } = view.result.current;
    client.setQueryData(keys.list(RESOURCES.applications), ["private"]);
    const after = fixtureIdentity(["platform.enquiries.manage"]);
    await act(async () => view.become(after));
    expect(client.getQueryData(keys.me())).toEqual(after);
    await waitFor(() => expect(client.getQueryData(keys.list(RESOURCES.applications))).toBeUndefined());
  });

  it("keeps data when the same permissions come back in another order", async () => {
    const view = renderAs(before, () => usePermissionSync());
    const { client } = view.result.current;
    client.setQueryData(keys.list(RESOURCES.applications), ["kept"]);
    await act(async () => view.become({ ...before, permissions: [...before.permissions].reverse() }));
    expect(client.getQueryData(keys.list(RESOURCES.applications))).toEqual(["kept"]);
  });

  it("re-checks access with the server once for a burst of refused requests", async () => {
    fetchMock.mockImplementation(async () =>
      jsonResponse({ error: { code: "forbidden", message: "No." } }, { status: 403 }),
    );
    renderAs(before, () => [useApplications({ status: [] }, page), useApplications({ status: ["accepted"] }, page)]);
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});
