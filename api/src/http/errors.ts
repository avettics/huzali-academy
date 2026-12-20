import type { FastifyError, FastifyInstance } from "fastify";

import { isAppError, type AppErrorCode } from "@/shared/errors";
import { loggableError } from "@/shared/safe-error";

/* HTTP status for each business error code. */
export const STATUS_BY_CODE: Record<AppErrorCode, number> = {
  validation_failed: 400,
  not_found: 404,
  conflict: 409,
  invalid_transition: 409,
  unauthenticated: 401,
  forbidden: 403,
  rate_limited: 429,
  unavailable: 503,
};

export type ErrorBody = {
  error: { code: string; message: string; details?: Record<string, unknown>; requestId: string };
};

/*
 * One error shape for every failure. Business errors keep their code and
 * safe details; anything unexpected becomes a generic 500 whose cause is
 * only logged (never returned), so database errors and stack traces stay
 * private.
 */
export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const requestId = String(request.id);
    if (isAppError(error)) {
      const status = STATUS_BY_CODE[error.code];
      const retryAfter = error.details?.retryAfterSeconds;
      if (status === 429 && typeof retryAfter === "number")
        reply.header("retry-after", String(retryAfter));
      if (status >= 500) request.log.warn({ code: error.code }, error.message);
      return reply.status(status).send({
        error: { code: error.code, message: error.message, details: error.details, requestId },
      } satisfies ErrorBody);
    }
    // Errors raised by Fastify itself for malformed requests.
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      const code =
        status === 413
          ? "payload_too_large"
          : status === 415
            ? "unsupported_media_type"
            : "bad_request";
      const message =
        status === 413
          ? "The request body is too large."
          : status === 415
            ? "Send the request body as JSON."
            : "The request could not be read.";
      return reply.status(status).send({ error: { code, message, requestId } } satisfies ErrorBody);
    }
    request.log.error({ error: loggableError(error) }, "unhandled error");
    return reply.status(500).send({
      error: {
        code: "internal_error",
        message: "Something went wrong. Please try again.",
        requestId,
      },
    } satisfies ErrorBody);
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send({
      error: { code: "not_found", message: "No such endpoint.", requestId: String(request.id) },
    } satisfies ErrorBody),
  );
}
