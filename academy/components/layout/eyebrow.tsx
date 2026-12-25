import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/*
 * The small uppercase label above headings and inside panels, in the
 * Heritage Gold text shade: one of the few deliberate gold accents. AA on
 * every surface it sits on (5.2:1 white, 4.9:1 Warm Cream, 4.7:1 Soft Zinc;
 * 8.2:1 in dark mode).
 */
export const eyebrowClassName =
  "text-xs font-semibold tracking-[0.2em] text-gold-foreground uppercase";

export function Eyebrow({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn(eyebrowClassName, className)} {...props} />;
}
