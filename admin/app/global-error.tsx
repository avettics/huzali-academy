"use client";

import { Button } from "@/components/ui/button";

import "./globals.css";

/*
 * Shown when even the root layout fails, so it can rely on nothing but its
 * own markup: no providers, theme or navigation.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-KE">
      <body className="flex min-h-svh items-center justify-center bg-background p-6 text-foreground">
        <title>Something went wrong · Huzali Admin</title>
        <main className="flex max-w-md flex-col items-center gap-4 text-center">
          <h1 className="text-xl font-semibold">Huzali Admin couldn’t be shown</h1>
          <p className="text-sm text-muted-foreground">
            Something went wrong. Try again, or come back in a few minutes.
          </p>
          <Button onClick={() => retry()}>Try again</Button>
        </main>
      </body>
    </html>
  );
}
