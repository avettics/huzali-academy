import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

/*
 * The site's one tick: a plain check in the brand primary, for checklists,
 * steps and success messages. Decorative; the text beside it carries the
 * meaning. (Checkbox and select keep the same glyph at control size.)
 */
export function Tick({ className }: { className?: string }) {
  return (
    <Check
      aria-hidden="true"
      className={cn("size-5 shrink-0 text-primary", className)}
    />
  );
}
