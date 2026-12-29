import type { useClerk } from "@clerk/nextjs";

export type SessionSource = Pick<ReturnType<typeof useClerk>, "session" | "addListener">;

export const SESSION_WAIT_MS = 10_000;

/*
 * The session token of the administrator this page was opened for.
 *
 * Right after signing in, Clerk opens the page while the browser has no
 * session yet, and its own getToken() answers null: the first requests would
 * be refused and the page would stay on an error. So wait for the session.
 * The token of anyone else is never returned. Without a session in time the
 * answer is null, and the API refuses the request.
 */
export async function sessionToken(clerk: SessionSource, clerkUserId: string): Promise<string | null> {
  const current = () => (clerk.session?.user?.id === clerkUserId ? clerk.session : null);
  if (!current()) {
    await new Promise<void>((resolve) => {
      let unsubscribe = () => {};
      const done = () => {
        clearTimeout(timer);
        unsubscribe();
        resolve();
      };
      const timer = setTimeout(done, SESSION_WAIT_MS);
      // Clerk may answer at once, before it has returned the way to unsubscribe. That first answer must not be
      // skipped: while Clerk is still loading, it is the one that brings the session.
      unsubscribe = clerk.addListener(() => {
        if (current()) done();
      });
      if (current()) done();
    });
  }
  return (await current()?.getToken()) ?? null;
}
