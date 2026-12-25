import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { eyebrowClassName } from "@/components/layout/eyebrow";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type FeatureCardProps = {
  /** A Lucide icon element; sized and coloured by the card. */
  icon?: ReactNode;
  /** Shown instead of an icon, e.g. "Step 1". */
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Makes the whole card one link, with an arrow. */
  href?: string;
  /** Title level: 3 (default) under a section h2. */
  headingLevel?: 2 | 3;
  className?: string;
};

/*
 * The site's one content card (the homepage course card's style): a white
 * card with the token border, an icon on a quiet neutral tile in the brand
 * primary (Deep Plum in light, Light Plum in dark), a serif title and a
 * muted description. Used for courses, features, principles, partnership
 * categories and steps, so every card reads the same.
 *
 * With `href` the whole card is one link (no nested controls), named by its
 * visible title and description (WCAG label in name): hover lifts the border and
 * nudges the arrow, keyboard focus gets the global focus ring, and only the
 * arrow moves, only when motion is allowed. Without `href` it is static.
 */
export function FeatureCard({
  icon,
  eyebrow,
  title,
  description,
  href,
  headingLevel = 3,
  className,
}: FeatureCardProps) {
  const Title = headingLevel === 2 ? "h2" : "h3";
  const hasLead = Boolean(icon || eyebrow || href);

  const card = (
    <Card
      className={cn(
        "h-full gap-0 px-6",
        href &&
          "transition-shadow duration-200 group-hover/feature:shadow-md group-hover/feature:ring-primary/25",
        !href && className,
      )}
    >
      {hasLead ? (
        <div className="flex items-start justify-between gap-4">
          {icon ? (
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-primary [&_svg]:size-5 [&_svg]:stroke-[1.75]">
              {icon}
            </span>
          ) : eyebrow ? (
            <span className={eyebrowClassName}>{eyebrow}</span>
          ) : (
            <span />
          )}
          {href ? (
            <ArrowRight
              aria-hidden="true"
              className="mt-1 size-4 shrink-0 text-muted-foreground transition-colors group-hover/feature:text-primary group-focus-visible/feature:text-primary motion-safe:transition-[color,translate] motion-safe:duration-200 motion-safe:group-hover/feature:translate-x-0.5"
            />
          ) : null}
        </div>
      ) : null}
      <Title
        className={cn(
          "font-heading text-xl leading-tight font-semibold tracking-tight text-balance text-foreground",
          icon ? "mt-5" : hasLead ? "mt-3" : null,
        )}
      >
        {title}
      </Title>
      {description ? (
        <p className="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">
          {description}
        </p>
      ) : null}
    </Card>
  );

  return href ? (
    <Link
      href={href}
      className={cn("group/feature block h-full rounded-xl", className)}
    >
      {card}
    </Link>
  ) : (
    card
  );
}
