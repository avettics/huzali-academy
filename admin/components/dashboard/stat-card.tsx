import type { LucideIcon } from "lucide-react";
import Link from "next/link";

import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type StatFigure = {
  key: string;
  label: string;
  value: React.ReactNode;
  note: string;
  href: string;
  icon: LucideIcon;
};

/*
 * shadcn's dashboard "section cards": label, figure, icon, and a note
 * underneath. The whole card opens the figure's page (one link per card,
 * named by its label). No trend badges: the overview has no history to
 * compare against, so none is invented.
 */
export function StatCard({ figure, className }: { figure: StatFigure; className?: string }) {
  const Icon = figure.icon;
  return (
    <Card
      className={cn(
        "@container/card relative gap-3 bg-linear-to-t from-primary/5 to-card shadow-xs transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/40 dark:bg-card",
        className,
      )}
    >
      <CardHeader>
        <CardDescription>
          <Link
            href={figure.href}
            className="after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none"
          >
            {figure.label}
          </Link>
        </CardDescription>
        <CardTitle className="min-w-0 text-xl font-semibold break-words tabular-nums @[15rem]/card:text-2xl">
          {figure.value}
        </CardTitle>
        <CardAction>
          <span className="hidden size-8 items-center justify-center rounded-lg bg-primary/8 text-primary @[12rem]/card:flex">
            <Icon className="size-4" aria-hidden="true" />
          </span>
        </CardAction>
      </CardHeader>
      <CardFooter className="min-w-0 text-xs text-muted-foreground">
        <span className="line-clamp-2">{figure.note}</span>
      </CardFooter>
    </Card>
  );
}

/* A responsive grid of stat cards: 2 columns on phones and tablets (an odd last card spans both), 3 on laptops, then as many as fit. */
export function StatCards({ figures, className }: { figures: StatFigure[]; className?: string }) {
  if (figures.length === 0) return null;
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] max-lg:[&>*:last-child:nth-child(odd)]:col-span-2",
        className,
      )}
    >
      {figures.map((figure) => (
        <StatCard key={figure.key} figure={figure} />
      ))}
    </div>
  );
}
