import createClient, { type Client } from "openapi-fetch";

import { apiUrl } from "@/lib/config";

import { ApiError, errorFromResponse } from "./errors";
import type { paths } from "./schema";

/*
 * Typed client for the Huzali API, generated from its OpenAPI contract
 * (`npm run api:types`). This app never imports backend code.
 *
 * Every request gets the administrator's Clerk session token, an
 * x-request-id for correlation with API logs, and a timeout combined with
 * any caller-supplied AbortSignal (TanStack Query passes one, so leaving a
 * page cancels its requests).
 */
export type ApiClient = Client<paths>;

export const DEFAULT_TIMEOUT_MS = 15_000;

export function createApiClient(options: {
  getToken?: () => Promise<string | null | undefined>;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): ApiClient {
  const fetchImpl = options.fetch ?? ((input: Request) => globalThis.fetch(input));
  const client = createClient<paths>({
    baseUrl: options.baseUrl ?? apiUrl,
    fetch: (request: Request) => fetchImpl(request),
  });
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  client.use({
    async onRequest({ request }) {
      const headers = new Headers(request.headers);
      const token = await options.getToken?.();
      if (token) headers.set("authorization", `Bearer ${token}`);
      if (!headers.has("x-request-id")) headers.set("x-request-id", crypto.randomUUID());
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
      return new Request(request, { headers, signal });
    },
  });
  return client;
}

type Result = { data?: unknown; error?: unknown; response: Response };
/* The `data` inside the API's `{ data }` envelope (undefined for 204). Uses the success branch of the response union only. */
type SuccessBody<R> = R extends { data: infer D; error?: never } ? D : never;
export type Payload<R> = [SuccessBody<R>] extends [never]
  ? undefined
  : [SuccessBody<R>] extends [{ data: infer X }]
    ? X
    : undefined;

/*
 * Awaits a client call and returns the envelope's data, or throws ApiError:
 * the API's own error (code, message, details, requestId), or status 0 for
 * network failure, timeout and cancellation.
 */
export async function unwrap<R extends Result>(call: Promise<R>): Promise<Payload<R>> {
  let result: R;
  try {
    result = await call;
  } catch (cause) {
    const name = (cause as { name?: string })?.name;
    throw new ApiError({
      status: 0,
      code: name === "TimeoutError" ? "timeout" : name === "AbortError" ? "aborted" : "network_error",
      message:
        name === "TimeoutError"
          ? "The Huzali service took too long to respond."
          : name === "AbortError"
            ? "The request was cancelled."
            : "Could not reach the Huzali service. Check your connection and try again.",
      cause,
    });
  }
  if (!result.response.ok) throw errorFromResponse(result.response, result.error);
  return (result.data as { data?: unknown } | undefined)?.data as Payload<R>;
}
