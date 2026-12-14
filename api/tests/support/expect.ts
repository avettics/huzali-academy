import { expect } from "vitest";

import { isAppError } from "@/shared/errors";

/* Asserts that a promise rejects with an AppError of the given code. */
export async function expectCode(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(isAppError(error) ? error.code : error).toBe(code);
}
