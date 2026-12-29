import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_WAIT_MS, sessionToken, type SessionSource } from "@/lib/auth/session-token";

/* Clerk as far as the token needs it: a session that can change, and its listeners. */
function clerkWith(userId: string | null) {
  const listeners = new Set<(resources: { session: unknown }) => void>();
  const skipped = new Set<(resources: { session: unknown }) => void>();
  const sessionOf = (id: string | null) => (id ? { user: { id }, getToken: async () => `token of ${id}` } : null);
  const clerk = {
    session: sessionOf(userId),
    loaded: true,
    addListener: (listener: (resources: { session: unknown }) => void, options?: { skipInitialEmit?: boolean }) => {
      if (clerk.loaded && !options?.skipInitialEmit) listener({ session: clerk.session });
      if (options?.skipInitialEmit) skipped.add(listener);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    clerk: clerk as unknown as SessionSource,
    listeners,
    /* Clerk's script arrives with a session: listeners that skip the first answer hear nothing. */
    load(id: string) {
      clerk.loaded = true;
      clerk.session = sessionOf(id);
      listeners.forEach((listener) => skipped.has(listener) || listener({ session: clerk.session }));
    },
    become(id: string | null) {
      clerk.session = sessionOf(id);
      listeners.forEach((listener) => listener({ session: clerk.session }));
    },
  };
}

describe("sessionToken", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("gives the session's token at once when there is one", async () => {
    const { clerk, listeners } = clerkWith("user_a");
    await expect(sessionToken(clerk, "user_a")).resolves.toBe("token of user_a");
    expect(listeners.size).toBe(0);
  });

  it("waits for the session right after signing in, then stops listening", async () => {
    const { clerk, become, listeners } = clerkWith(null);
    const token = sessionToken(clerk, "user_a");
    become(null);
    expect(listeners.size).toBe(1);
    become("user_a");
    await expect(token).resolves.toBe("token of user_a");
    expect(listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not miss the session when Clerk was still loading", async () => {
    const { clerk, load, listeners } = clerkWith(null);
    (clerk as unknown as { loaded: boolean }).loaded = false;
    const token = sessionToken(clerk, "user_a");
    load("user_a");
    await expect(token).resolves.toBe("token of user_a");
    expect(listeners.size).toBe(0);
  });

  it("never gives another person's token, and stops waiting", async () => {
    const { clerk, become, listeners } = clerkWith("user_b");
    const token = sessionToken(clerk, "user_a");
    become("user_b");
    await vi.advanceTimersByTimeAsync(SESSION_WAIT_MS);
    await expect(token).resolves.toBeNull();
    expect(listeners.size).toBe(0);
  });
});
