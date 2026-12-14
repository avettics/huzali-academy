/*
 * Public configuration, inlined at build time (NEXT_PUBLIC_*). Set per
 * environment before `next build`.
 */
const trim = (url: string) => url.replace(/\/+$/, "");

export const siteUrl = trim(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001");

/* The Huzali API: http://localhost:4000 locally, https://api.huzali.com in production. */
export const apiUrl = trim(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000");
