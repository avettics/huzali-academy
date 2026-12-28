"use client";

import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";
import type { ReactNode } from "react";

import { useHydrated } from "@/hooks/use-hydrated";

/*
 * Light, dark or system theme, remembered in this browser (localStorage
 * "theme"). Class-based: `.dark` on <html> re-maps the semantic tokens in
 * globals.css. Visitors who haven't chosen get light. next-themes sets the
 * class with a small inline script before the page paints, so there is no
 * flash; this is the only client boundary the theme adds around the page,
 * and its children stay Server Components.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      disableTransitionOnChange
    >
      <ThemeColor />
      {children}
    </NextThemesProvider>
  );
}

/*
 * The browser's own bars, matching the site's theme rather than the
 * device's: a visitor who hasn't chosen gets light on a dark phone too.
 * These are the `--background` values in globals.css.
 */
function ThemeColor() {
  const { resolvedTheme } = useTheme();
  const dark = useHydrated() && resolvedTheme === "dark";
  return <meta name="theme-color" content={dark ? "#09090b" : "#ffffff"} />;
}
