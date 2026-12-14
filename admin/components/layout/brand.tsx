import Link from "next/link";

import { cn } from "@/lib/utils";

/*
 * The established Huzali wordmark (Playfair Display "Huzali", as on the
 * Academy site; no logo asset exists yet) with an "Admin" label. In the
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
        className={cn("flex min-w-0 items-baseline gap-1.5", collapsible && "group-data-[collapsible=icon]:hidden")}
      >
        <span className="font-brand text-[22px] leading-none font-medium tracking-[-0.02em] text-foreground">
          Huzali
        </span>
        <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Admin</span>
      </span>
    </Link>
  );
}
