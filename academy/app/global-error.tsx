"use client";

import { Button } from "@/components/ui/button";

import "./globals.css";

/*
 * Last resort, when the site's own layout fails: it replaces the whole
 * document, so it stays plain and depends on as little as possible.
 */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center gap-6 p-6 text-center">
        <title>Something went wrong | Huzali Academy</title>
        <div role="alert">
          <h1 className="text-3xl font-semibold tracking-tight">
            Something went wrong
          </h1>
          <p className="mt-3 text-muted-foreground">
            Huzali Academy’s website couldn’t load. Please try again.
          </p>
        </div>
        <Button size="cta" onClick={() => retry()}>
          Try again
        </Button>
      </body>
    </html>
  );
}
