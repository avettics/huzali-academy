"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ReactNode } from "react";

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
      {children}
    </NextThemesProvider>
  );
}
