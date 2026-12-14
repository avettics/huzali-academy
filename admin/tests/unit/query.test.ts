import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { makeQueryClient } from "@/lib/query/client";
import { adminKeys } from "@/lib/query/keys";

const transient = () => new ApiError({ status: 503, code: "unavailable", message: "down" });
const final = (status = 400) => new ApiError({ status, code: "bad_request", message: "no" });

describe("query keys", () => {
  it("scopes every key to the administrator", () => {
    const a = adminKeys("admin-a");
    expect(a.me()).toEqual(["admin", "admin-a", "me"]);
    expect(a.list("applications", { page: 2 })).toEqual(["admin", "admin-a", "applications", "list", { page: 2 }]);
    expect(a.detail("applications", "x")).toEqual(["admin", "admin-a", "applications", "detail", "x"]);
    expect(a.resource("applications")).toEqual(["admin", "admin-a", "applications"]);
    expect(adminKeys("admin-b").me()).not.toEqual(a.me());
  });

  it("removing one administrator's root key clears all their data and nobody else's", () => {
    const client = makeQueryClient();
    client.setQueryData(adminKeys("a").me(), 1);
    client.setQueryData(adminKeys("a").list("applications"), 2);
    client.setQueryData(adminKeys("b").me(), 3);
    client.removeQueries({ queryKey: adminKeys("a").all });
    expect(client.getQueryData(adminKeys("a").me())).toBeUndefined();
    expect(client.getQueryData(adminKeys("a").list("applications"))).toBeUndefined();
    expect(client.getQueryData(adminKeys("b").me())).toBe(3);
  });
});

describe("query client defaults", () => {
  it("retries transient read failures at most twice", async () => {
    const client = makeQueryClient();
    client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 0 } });
    const fn = vi.fn().mockRejectedValue(transient());
    await client.fetchQuery({ queryKey: ["t"], queryFn: fn }).catch(() => undefined);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it.each([400, 401, 403, 404, 409])("does not retry a %i", async (status) => {
    const client = makeQueryClient();
    client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 0 } });
    const fn = vi.fn().mockRejectedValue(final(status));
    await client.fetchQuery({ queryKey: ["f", status], queryFn: fn }).catch(() => undefined);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("never retries a mutation, even after a transient failure", async () => {
    const client = makeQueryClient();
    const fn = vi.fn().mockRejectedValue(transient());
    const mutation = client.getMutationCache().build(client, { mutationFn: fn });
    await mutation.execute(undefined).catch(() => undefined);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("reports 401/403 from queries and mutations so access is re-checked", async () => {
    const onAuthError = vi.fn();
    const client = makeQueryClient({ onAuthError });
    await client.fetchQuery({ queryKey: ["q"], queryFn: () => Promise.reject(final(401)) }).catch(() => undefined);
    const mutation = client.getMutationCache().build(client, { mutationFn: () => Promise.reject(final(403)) });
    await mutation.execute(undefined).catch(() => undefined);
    await client.fetchQuery({ queryKey: ["n"], queryFn: () => Promise.reject(final(404)) }).catch(() => undefined);
    expect(onAuthError.mock.calls.map(([e]) => e.status)).toEqual([401, 403]);
  });
});
