import { ArrowUpRight } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { panelVariants } from "@/components/layout/panel";
import { cn } from "@/lib/utils";

/*
 * Verified impact content (confirmed by the owner, 2026-12-25): 54 girls
 * trained in total across Editions 1 and 2 (not per edition, and not
 * "graduates"); the third edition is in preparation. Historical impact only:
 * it is not derived from, or written to, admissions or enrolment records.
 */
const achievement = {
  value: "54",
  label: "Girls trained",
  context: "Across our first two editions",
};

const nextChapter = {
  title: "Preparing for our third edition",
  description:
    "As we prepare for our third edition, we remain committed to empowering more girls through education and skills development.",
};

/*
 * Our Impact: an editorial, left-aligned introduction on the alternate
 * surface, then one white achievement panel: the combined figure beside
 * the forward-looking message (stacked, with a horizontal divider, below `md`).
 */
export function HomeImpact() {
  return (
    <Section
      spacing="compact"
      aria-labelledby="home-impact-title"
      className="bg-surface-alt"
    >
      <Container>
        <SectionIntro
          eyebrow="Our Impact"
          title="Every skill is a step forward."
          titleId="home-impact-title"
          description="Through our first two editions, Huzali Academy has trained 54 girls, equipping them with practical skills and creating opportunities for personal and professional growth."
        />

        <Reveal
          delay={1}
          className={cn(
            panelVariants({ tone: "card", padding: "none" }),
            "mt-10 grid md:grid-cols-2 lg:mt-12",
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
      </Container>
    </Section>
  );
}
