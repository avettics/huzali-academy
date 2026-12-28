import { useEffect, useEffectEvent } from "react";

/*
 * Runs when the browser brings this page back exactly as it was left (its
 * back/forward cache), e.g. pressing Back on the payment provider's page.
 * React state is still there, so a "leaving the page" state must be undone.
 */
export function usePageRestored(onRestored: () => void) {
  const restored = useEffectEvent(onRestored);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) restored();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);
}
