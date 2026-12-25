import { ArrowUpRight } from "lucide-react";

import { panelVariants } from "@/components/layout/panel";
import { Reveal } from "@/components/motion/reveal";
import { impact } from "@/lib/impact";
import { cn } from "@/lib/utils";

/*
 * The verified achievement panel (lib/impact.ts), shared by the homepage and
 * the Support page: the combined figure beside the forward-looking message
 * (stacked, with a horizontal divider, below `md`).
 */
export function ImpactPanel({ className }: { className?: string }) {
  const { achievement, nextChapter } = impact;
  return (
    <Reveal
      delay={1}
      className={cn(
        panelVariants({ tone: "card", padding: "none" }),
        "grid md:grid-cols-2",
        className,
      )}
    >
      <div className="p-6 sm:p-8 lg:p-10">
        <h3>
          <span className="block font-heading text-6xl leading-none font-semibold tracking-tight text-primary lining-nums sm:text-7xl">
            {achievement.value}
          </span>
          <span className="mt-4 block text-lg font-semibold text-foreground">
            {achievement.label}
          </span>
        </h3>
        <p className="mt-1 text-base text-muted-foreground">
          {achievement.context}
        </p>
      </div>

      <div className="border-t border-border p-6 sm:p-8 md:flex md:flex-col md:justify-center md:border-t-0 md:border-l lg:p-10">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <ArrowUpRight
            className="size-5 shrink-0 text-primary"
            aria-hidden="true"
          />
          {nextChapter.title}
        </h3>
        <p className="mt-2 max-w-md text-base leading-relaxed text-pretty text-muted-foreground">
          {nextChapter.description}
        </p>
      </div>
    </Reveal>
  );
}
