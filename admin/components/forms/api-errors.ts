import type { FieldPath, FieldValues, UseFormSetError } from "react-hook-form";

import { isApiError } from "@/lib/api/errors";

/*
 * Puts the API's field-level validation messages on the matching fields
 * (issue paths are dot-joined, the same as react-hook-form names) and
 * returns what's left as a form-level message.
 */
export function applyApiErrors<TValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TValues>,
  fields: readonly FieldPath<TValues>[],
): { message: string; requestId?: string } | null {
  if (!isApiError(error)) return { message: "Something went wrong. Try again." };
  const known = new Set<string>(fields);
  let unmatched = false;
  let first = true;
  for (const issue of error.issues) {
    if (known.has(issue.path)) {
      setError(issue.path as FieldPath<TValues>, { type: "server", message: issue.message }, { shouldFocus: first });
      first = false;
    } else {
      unmatched = true;
    }
  }
  if (error.issues.length > 0 && !unmatched) return null;
  return { message: error.message, requestId: error.requestId };
}
