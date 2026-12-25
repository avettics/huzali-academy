import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/*
 * The small uppercase label above headings and inside panels. Purple, with
 * the deeper purple on the lilac alternate surface so it keeps AA contrast
 * there (4.28:1 would fall short; the deeper shade is 5.75:1). In dark mode
 * both shades are light purples well above AA.
 */
export const eyebrowClassName =
  "text-xs font-semibold tracking-[0.2em] text-primary uppercase in-[.bg-surface-alt]:text-primary-hover";

export function Eyebrow({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn(eyebrowClassName, className)} {...props} />;
}
