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
export const apiBaseUrl: string | null =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === "production" ? null : "http://localhost:4000");

/*
 * Admissions, the enquiry forms and the privacy notice they link to go live
 * only when a production build is given NEXT_PUBLIC_API_URL. Without it they
 * stay off: no API calls, the general admissions text, the contact email
 * instead of forms, and no privacy notice page.
 */
export const onlineFeaturesEnabled = apiBaseUrl !== null;

/*
 * A request the API hasn't answered in this time fails like a network error,
 * so pages and forms show their "try again" state instead of waiting
 * forever. Retrying is safe: application forms resend the same submission
 * key, and payments reuse the open checkout.
 */
const TIMEOUT_MS = 15_000;

/* Never called while online features are off (the base address is unroutable). */
export const api = createClient<paths>({
  baseUrl: apiBaseUrl ?? "https://api.invalid",
  fetch: (request: Request) =>
    fetch(
      new Request(request, {
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(TIMEOUT_MS),
        ]),
      }),
    ),
});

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
