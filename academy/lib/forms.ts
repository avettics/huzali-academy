/*
 * What the public forms share: quick browser-side checks (feedback only; the
 * API decides) and reading the API's error answers.
 */

export function isFullName(value: string) {
  const name = value.replace(/\s+/g, " ").trim();
  return name.length >= 2 && /\p{L}/u.test(name);
}

export function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isPhone(value: string) {
  return /^\+?[\d\s().-]{6,32}$/.test(value.trim());
}

type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    details?: { issues?: { path: string; message: string }[] };
  };
};

/* The API's error envelope, whatever arrived (a proxy's error page has none). */
export function readApiError(error: unknown) {
  const body = (error as ApiErrorBody | undefined)?.error;
  return {
    code: body?.code,
    message: body?.message,
    issues: body?.details?.issues ?? [],
  };
}

/* For the `ref` of a message that replaces a form: the reader's place moves to it. */
export function focusOnMount(element: HTMLElement | null) {
  element?.focus();
}
