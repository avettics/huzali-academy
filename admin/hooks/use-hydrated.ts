"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/*
 * False on the server and while this part of the page is being hydrated,
 * then true (always true on pages opened by a link). For anything the
 * browser may already know by then but the server could not.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
