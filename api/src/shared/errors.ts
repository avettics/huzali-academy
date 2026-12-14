/*
 * Errors that services throw on purpose. Each has a stable code a future
 * interface can map to a message or status; anything else is unexpected.
 */
export type AppErrorCode =
  | "validation_failed"
  | "not_found"
  | "conflict"
  | "invalid_transition"
  | "unauthenticated"
  | "forbidden"
  | "rate_limited"
  | "unavailable";

export class AppError extends Error {
  constructor(
    readonly code: AppErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const validationFailed = (message: string, details?: Record<string, unknown>) =>
  new AppError("validation_failed", message, details);
export const notFound = (entity: string) => new AppError("not_found", `${entity} not found.`);
export const conflict = (message: string, details?: Record<string, unknown>) =>
  new AppError("conflict", message, details);
export const invalidTransition = (entity: string, from: string, to: string) =>
  new AppError("invalid_transition", `${entity} cannot move from ${from} to ${to}.`, {
    from,
    to,
  });

export function isAppError(error: unknown, code?: AppErrorCode): error is AppError {
  return error instanceof AppError && (code === undefined || error.code === code);
}

/* PostgreSQL error codes we translate into AppErrors. */
function pgCode(error: unknown): { code?: string; constraint?: string } {
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth++) {
    const candidate = current as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return {
        code: candidate.code,
        constraint: typeof candidate.constraint === "string" ? candidate.constraint : undefined,
      };
    }
    current = candidate.cause;
  }
  return {};
}

/*
 * Unique constraints whose violation is one input field's fault, so forms
 * can mark that field (same `issues` shape as validation errors).
 */
const UNIQUE_FIELDS: Record<string, { path: string; message: string }> = {
  locations_slug_unique: { path: "slug", message: "Another location already uses this slug." },
  programmes_slug_unique: { path: "slug", message: "Another programme already uses this slug." },
  editions_slug_unique: { path: "slug", message: "Another edition already uses this slug." },
  editions_sequence_unique: {
    path: "sequence",
    message: "Another edition already has this number.",
  },
  intakes_slug_unique: { path: "slug", message: "Another intake already uses this slug." },
  training_classes_offering_name_key: {
    path: "name",
    message: "This programme already has a class with this name.",
  },
};

/* Runs a database operation, turning constraint violations into AppErrors. */
export async function translateDbErrors<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AppError) throw error;
    const { code, constraint } = pgCode(error);
    if (code === "23505") {
      const field = constraint ? UNIQUE_FIELDS[constraint] : undefined;
      throw conflict("A record with these details already exists.", {
        constraint,
        ...(field && { issues: [field] }),
      });
    }
    if (code === "23503" || code === "23001")
      throw conflict("This change conflicts with related records.", {
        constraint,
      });
    if (code === "23514" || code === "23P01")
      throw validationFailed("This change breaks a data rule.", { constraint });
    throw error;
  }
}
