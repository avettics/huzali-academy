"use client";

import { useCallback, useState } from "react";

/*
 * One idempotency key per intended submission (for payment forms and other
 * non-repeatable actions). Retrying the same submission, after a network
 * failure say, reuses the key, so the API returns the original result
 * instead of acting twice. Call `reset()` only after success, or when the
 * administrator changes what they are submitting.
 */
export function useIdempotencyKey() {
  const [key, setKey] = useState(() => crypto.randomUUID());
  const reset = useCallback(() => setKey(crypto.randomUUID()), []);
  return { key, reset };
}
