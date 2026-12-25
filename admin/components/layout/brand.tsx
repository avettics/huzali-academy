import Link from "next/link";

import { cn } from "@/lib/utils";

/*
 * "Huzali Admin" as one heading: both words in the Playfair Display
 * wordmark style, same size, weight and colour, on one line. In the
 * collapsed sidebar only the "H" monogram shows.
 */
export function Brand({ className, collapsible = false }: { className?: string; collapsible?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Huzali Admin home"
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-background font-brand text-lg leading-none font-medium text-foreground"
      >
        H
      </span>
      <span
        className={cn(
          "min-w-0 font-brand text-[22px] leading-none font-medium tracking-[-0.02em] whitespace-nowrap text-foreground",
          collapsible && "group-data-[collapsible=icon]:hidden",
        )}
      >
        Huzali Admin
      </span>
    </Link>
  );
}
