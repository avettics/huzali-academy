/*
 * Whether Clerk can be used. Without keys the app shows "sign-in is not
 * configured" and never renders protected content: there is no bypass.
 * Production keys (pk_live_) are refused on a localhost site URL so local
 * development cannot run against the production instance.
 */
export type ClerkConfigState = { ok: true } | { ok: false; reason: "missing" | "production-key-on-localhost" };

export function clerkConfigState(env: {
  publishableKey?: string;
  secretKey?: string;
  siteUrl: string;
  /* The secret key is only visible on the server; skip its check in the browser. */
  checkSecret?: boolean;
}): ClerkConfigState {
  const { publishableKey, secretKey, siteUrl, checkSecret = true } = env;
  if (!publishableKey || (checkSecret && !secretKey)) return { ok: false, reason: "missing" };
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(siteUrl);
  const live = publishableKey.startsWith("pk_live_") || (checkSecret && secretKey?.startsWith("sk_live_"));
  if (local && live) return { ok: false, reason: "production-key-on-localhost" };
  return { ok: true };
}

/* Server-side state from the environment. */
export function serverClerkConfigState(): ClerkConfigState {
  return clerkConfigState({
    publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    secretKey: process.env.CLERK_SECRET_KEY,
    siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001").replace(/\/+$/, ""),
  });
}
