import type { ReactNode } from "react";

import { Reveal } from "@/components/motion/reveal";
import { cn } from "@/lib/utils";
import { Eyebrow } from "@/components/layout/eyebrow";

type SectionIntroProps = {
  /** Small uppercase label above the heading. Omit for none. */
  eyebrow?: string;
  /** Section heading (the section's h2, or the page's h1). */
  title: ReactNode;
  /** `id` for the heading, so the section can use `aria-labelledby`. */
  titleId: string;
  /** Short supporting copy, visually secondary to the heading. */
  description?: ReactNode;
  /** `left` (default), aligned to the Container's left edge, or `center`. */
  align?: "left" | "center";
  /** 2 (default) for a section heading; 1 when the intro opens a page. */
  headingLevel?: 1 | 2;
};

/*
 * Section introduction: eyebrow, Playfair heading and a narrower Manrope
 * description. Left-aligned by default; centered when explicitly asked.
 *
 * Left-aligned (default): starts at the Container's content edge, like the
 * photographs and cards below it. The heading may use the full content width
 * (wrapping naturally, balanced, when it doesn't fit); the description is
 * capped at `max-w-2xl` (~75 characters per line on desktop).
 *
 * Centered: one centred block within `max-w-3xl` (room for a one-line
 * heading on desktop) with a narrower `max-w-lg` description.
 */
export function SectionIntro({
  eyebrow,
  title,
  titleId,
  description,
  align = "left",
  headingLevel = 2,
}: SectionIntroProps) {
  const centered = align === "center";
  const Heading = headingLevel === 1 ? "h1" : "h2";
  // A page's h1 is always a clear step above its section headings, at the
  // homepage hero's scale (36 / 48 / 54 px against 30 / 36 / 44 px).
  const pageTitle = headingLevel === 1;

  return (
    <div className={cn(centered && "mx-auto max-w-3xl text-center")}>
      <Reveal>
        {/* Small purple text takes the darker purple on lilac (contrast). */}
        {eyebrow ? <Eyebrow className="mb-4">{eyebrow}</Eyebrow> : null}
        <Heading
          id={titleId}
          className={cn(
            "font-heading font-semibold tracking-tight text-balance",
            pageTitle
              ? "text-4xl leading-[1.08] sm:text-5xl xl:text-[3.375rem]"
              : "text-3xl leading-[1.12] sm:text-4xl lg:text-[2.75rem]",
          )}
        >
          {title}
        </Heading>
      </Reveal>

      {description ? (
        <Reveal
          as="p"
          delay={1}
          className={cn(
            "mt-5 text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg",
            pageTitle && "lg:text-xl",
            centered ? "mx-auto max-w-lg" : "max-w-2xl",
          )}
        >
          {description}
        </Reveal>
      ) : null}
    </div>
  );
}
