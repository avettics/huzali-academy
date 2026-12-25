import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/*
 * The site's plain content panels: one radius (rounded-xl) and a small set of
 * surfaces, so every panel looks the same in light and dark themes.
 *   muted    the soft lilac/neutral alternate surface (most panels)
 *   outline  a hairline border on the page background
 *   card     the card surface with a hairline ring
 *   plain    the page background, for a panel nested inside a muted one
 * Use `panelVariants` on components that render their own element (Reveal),
 * or `Panel` for a plain div. Structured content with a header uses `Card`.
 */
export const panelVariants = cva("rounded-xl", {
  variants: {
    tone: {
      muted: "bg-surface-alt",
      outline: "border border-border",
      card: "bg-card ring-1 ring-border",
      plain: "bg-background",
    },
    padding: {
      none: "",
      default: "p-5 sm:p-6",
      roomy: "p-6 sm:p-8",
      spacious: "p-6 sm:p-8 lg:p-10",
    },
  },
  defaultVariants: { tone: "muted", padding: "default" },
});

export function Panel({
  tone,
  padding,
  className,
  ...props
}: ComponentProps<"div"> & VariantProps<typeof panelVariants>) {
  return (
    <div
      className={cn(panelVariants({ tone, padding }), className)}
      {...props}
    />
  );
}
