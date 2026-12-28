import * as React from "react";
import { cn } from "@/lib/utils";

/*
 * Huzali: tinted from the text colour rather than `muted`, so it shows on
 * white, cream and dark surfaces alike. Decorative: the loading region
 * around it carries the label.
 */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("animate-pulse rounded-lg bg-foreground/10", className)}
      {...props}
    />
  );
}

export { Skeleton };
