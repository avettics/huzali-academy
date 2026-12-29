import { useQueryClient } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { adminKeys } from "@/lib/query/keys";
import { AdminProviders, useAdminContext } from "@/providers/admin-providers";

import { fixtureIdentity } from "./fixtures";

const clerk = vi.hoisted(() => ({
  auth: { userId: "user_a" as string | null, isLoaded: true },
  signOut: vi.fn(async () => undefined),
  refresh: vi.fn(),
}));
const leave = vi.hoisted(() => ({ openSignIn: vi.fn(), reloadPage: vi.fn() }));
vi.mock("@/lib/auth/leave", () => leave);

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => clerk.auth,
  useClerk: () => ({ signOut: clerk.signOut }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: clerk.refresh, push: vi.fn() }) }));

let captured: { client: ReturnType<typeof useQueryClient>; signOut: () => Promise<void> } | null = null;
function Probe() {
  const client = useQueryClient();
  const { signOut } = useAdminContext();
  useEffect(() => {
    captured = { client, signOut };
  });
  return <p>ready</p>;
}

const identity = fixtureIdentity(["academy.applications.read"]);

describe("AdminProviders", () => {
  beforeEach(() => {
    clerk.auth.userId = "user_a";
    clerk.signOut.mockClear();
    clerk.refresh.mockClear();
    leave.openSignIn.mockClear();
    leave.reloadPage.mockClear();
    captured = null;
  });

  it("clears the cache before signing out, then loads a new page", async () => {
    render(
      <AdminProviders identity={identity} clerkUserId="user_a">
        <Probe />
      </AdminProviders>,
    );
    captured!.client.setQueryData(adminKeys(identity.adminUserId).me(), identity);
    const order: string[] = [];
    clerk.signOut.mockImplementationOnce(async () => {
      order.push(`signOut:cache=${captured!.client.getQueryCache().getAll().length}`);
    });
    await act(() => captured!.signOut());
    expect(order).toEqual(["signOut:cache=0"]);
    expect(clerk.signOut).toHaveBeenCalledWith(leave.openSignIn);
  });

  it.each([
    ["another user signs in", "user_b", leave.reloadPage],
    ["the session ends", null, leave.openSignIn],
  ])("clears the cache and loads a new page when %s in another tab", (_, nextUser, loads) => {
    const { rerender } = render(
      <AdminProviders identity={identity} clerkUserId="user_a">
        <Probe />
      </AdminProviders>,
    );
    captured!.client.setQueryData(adminKeys(identity.adminUserId).list("applications"), [1, 2]);
    expect(loads).not.toHaveBeenCalled();

    clerk.auth.userId = nextUser;
    rerender(
      <AdminProviders identity={identity} clerkUserId="user_a">
        <Probe />
      </AdminProviders>,
    );
    expect(captured!.client.getQueryCache().getAll()).toHaveLength(0);
    expect(loads).toHaveBeenCalledTimes(1);
  });

  it("gives a different administrator a fresh cache (mounted with key=adminUserId)", () => {
    const other = fixtureIdentity([], { adminUserId: "00000000-0000-4000-8000-000000000002" });
    const { rerender } = render(
      <AdminProviders key={identity.adminUserId} identity={identity} clerkUserId="user_a">
        <Probe />
      </AdminProviders>,
    );
    const first = captured!.client;
    first.setQueryData(["admin", identity.adminUserId, "x"], 1);
    rerender(
      <AdminProviders key={other.adminUserId} identity={other} clerkUserId="user_a">
        <Probe />
      </AdminProviders>,
    );
    expect(captured!.client).not.toBe(first);
    expect(captured!.client.getQueryCache().getAll()).toHaveLength(0);
    expect(screen.getByText("ready")).toBeTruthy();
  });
});
