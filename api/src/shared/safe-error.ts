export type SafeError = {
  type: string;
  code?: string;
  constraint?: string;
  table?: string;
  message?: string;
};

const SQLSTATE = /^[0-9A-Z]{5}$/;

/*
 * What may be logged about an error. Database errors: the SQLSTATE and the
 * names of the table and constraint, never the message or detail (they can
 * quote row values), and never a Drizzle "Failed query" message (it lists
 * the query parameters). Other errors: the message with connection
 * strings, email addresses and long numbers removed.
 */
export function safeError(error: unknown): SafeError {
  const chain: unknown[] = [];
  for (let e: unknown = error; e && chain.length < 5; e = (e as { cause?: unknown }).cause) {
    chain.push(e);
  }
  const top = chain[0];
  const type =
    top instanceof Error
      ? top.constructor?.name && top.constructor.name !== "Error"
        ? top.constructor.name
        : top.name || "Error"
      : typeof top;
  const database = chain.find(
    (e) =>
      typeof (e as { code?: unknown })?.code === "string" &&
      SQLSTATE.test((e as { code: string }).code),
  ) as { code: string; constraint?: string; table?: string } | undefined;
  if (database) {
    return {
      type,
      code: database.code,
      ...(database.constraint ? { constraint: database.constraint } : {}),
      ...(database.table ? { table: database.table } : {}),
    };
  }
  // A failed query (Drizzle's error does not set its name): its message lists
  // the parameters, so nothing from it is logged.
  if (
    chain.some(
      (e) =>
        (typeof e === "object" && e !== null && ("params" in e || "query" in e)) ||
        (e instanceof Error && /failed query|params:/i.test(e.message)),
    )
  ) {
    return { type };
  }
  const code = (top as { code?: unknown })?.code;
  const message = top instanceof Error ? redact(top.message) : undefined;
  return { type, ...(typeof code === "string" ? { code } : {}), ...(message ? { message } : {}) };
}

function redact(text: string) {
  return text
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"']+/gi, "<url>")
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, "<email>")
    .replace(/\+?\d[\d\s-]{6,}\d/g, "<number>")
    .slice(0, 200);
}

/*
 * An error as one short line for storing (e.g. on a webhook event):
 * safeError's fields only, so no query parameters, row values, URLs,
 * email addresses or phone numbers.
 */
export function safeErrorText(error: unknown) {
  const e = safeError(error);
  return [
    e.type,
    e.code && `code=${e.code}`,
    e.constraint && `constraint=${e.constraint}`,
    e.table && `table=${e.table}`,
    e.message,
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 300);
}

/*
 * What a request log may hold about an unexpected error: safeError plus the
 * stack frames (file and line only; the stack's first line repeats the
 * message, which for a failed query lists its parameters).
 */
export function loggableError(error: unknown) {
  const stack = error instanceof Error && typeof error.stack === "string" ? error.stack : "";
  const frames = stack
    .split("\n")
    .filter((line) => line.trimStart().startsWith("at "))
    .slice(0, 15)
    .map((line) => line.trim());
  return { ...safeError(error), ...(frames.length ? { frames } : {}) };
}
