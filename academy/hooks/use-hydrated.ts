import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/*
 * False on the server and for the first client render, then true: for values
 * only the browser knows, so the first render always matches the server's.
 */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
