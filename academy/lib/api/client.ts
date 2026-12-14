import createClient from "openapi-fetch";

import type { components, paths } from "./schema";

/*
 * Typed client for the Huzali API (api.huzali.com). Types come from the
 * API's OpenAPI contract (`npm run api:types` regenerates lib/api/schema.ts
 * from ../api/openapi.json); this site never imports backend code.
 *
 * Public Academy endpoints need no credentials. NEXT_PUBLIC_API_URL is
 * inlined at build time, so set it per environment before `next build`.
 */
export const apiBaseUrl =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export const api = createClient<paths>({ baseUrl: apiBaseUrl });

/* The error envelope every failed API request returns. */
export type ApiError = {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId: string;
  };
};

export type { components, paths };
