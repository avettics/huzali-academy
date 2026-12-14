/*
 * One error type for every failed API call. `status` 0 means the request
 * never got an HTTP answer (network failure, timeout, cancellation).
 */
export type ApiErrorCode =
  | "validation_failed"
  | "not_found"
  | "conflict"
  | "invalid_transition"
  | "unauthenticated"
  | "forbidden"
  | "rate_limited"
  | "unavailable"
  | "internal_error"
  | "payload_too_large"
  | "unsupported_media_type"
  | "bad_request"
  | "network_error"
  | "timeout"
  | "aborted"
  | (string & {});

export type FieldIssue = { path: string; message: string };

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: Record<string, unknown>;
  readonly requestId?: string;

  constructor(init: {
    status: number;
    code: ApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
    requestId?: string;
    cause?: unknown;
  }) {
    super(init.message, { cause: init.cause });
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.details = init.details;
    this.requestId = init.requestId;
  }

  /* Field-level problems from a 400 validation_failed response. */
  get issues(): FieldIssue[] {
    const issues = this.details?.issues;
    return Array.isArray(issues)
      ? issues.filter(
          (i): i is FieldIssue => typeof i === "object" && i !== null && typeof (i as FieldIssue).path === "string",
        )
      : [];
  }

  /* Session missing/expired (401), not an administrator or lacking permission (403). */
  get isAuthError() {
    return this.status === 401 || this.status === 403;
  }

  /* Worth retrying automatically: only network failures, timeouts and 5xx on reads. */
  get isTransient() {
    return this.status === 0 ? this.code !== "aborted" : this.status >= 500 || this.status === 429;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

type ErrorEnvelope = {
  error?: { code?: string; message?: string; details?: Record<string, unknown>; requestId?: string };
};

/* Builds an ApiError from a failed response and its parsed body (if any). */
export function errorFromResponse(response: Response, body: unknown): ApiError {
  const envelope = (body ?? {}) as ErrorEnvelope;
  const fallback =
    response.status === 401
      ? "Your session has expired. Please sign in again."
      : response.status === 403
        ? "You do not have access to this."
        : response.status >= 500
          ? "The Huzali service is unavailable. Please try again."
          : "The request could not be completed.";
  return new ApiError({
    status: response.status,
    code: envelope.error?.code ?? (response.status >= 500 ? "unavailable" : "bad_request"),
    message: envelope.error?.message ?? fallback,
    details: envelope.error?.details,
    requestId: envelope.error?.requestId ?? response.headers.get("x-request-id") ?? undefined,
  });
}
