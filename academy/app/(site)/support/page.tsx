import type { Metadata } from "next";

import { ImpactPanel } from "@/components/impact/impact-panel";
import { Container } from "@/components/layout/container";
import { panelVariants } from "@/components/layout/panel";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { SupportContribution } from "@/components/support/support-contribution";
import { impact } from "@/lib/impact";
import { missionStatement } from "@/lib/mission";
import { cn } from "@/lib/utils";

/*
 * Support the Academy: always public, whatever online payment availability.
 * Why support (the approved mission and the verified impact), then how to
 * support, with the contribution panel. Everything but the panel's form is
 * static, so the page stays up if the API is down; the panel streams in
 * the form only when online contributions are on.
 */

const description =
  "Support practical beauty education for girls and young women at Huzali Academy.";

export const metadata: Metadata = {
  title: "Support the Academy",
  description,
  alternates: { canonical: "/support" },
};

export default function SupportPage() {
  return (
    <>
      <PageHeader
        title="Support the Academy"
        description="Help create opportunities through beauty education."
        artwork="minimal"
      />

      <Section
        spacing="compact"
        aria-labelledby="support-why-title"
        className="bg-background"
      >
        <Container>
          <SectionIntro
            align="center"
            eyebrow="Our Mission"
            title="Why your support matters."
            titleId="support-why-title"
            description={missionStatement}
          />
          <Reveal
            as="p"
            delay={1}
            className="mx-auto mt-6 max-w-2xl text-center text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg"
          >
            {impact.summary}
          </Reveal>
          <ImpactPanel className="mx-auto mt-10 max-w-4xl lg:mt-12" />
        </Container>
      </Section>

      <Section
        spacing="compact"
        aria-labelledby="support-how-title"
        className="bg-surface-alt"
      >
        <Container>
          <SectionIntro
            align="center"
            eyebrow="Support Our Work"
            title="Help us reach more girls."
            titleId="support-how-title"
            description="Your support helps girls and young women gain practical skills, confidence and a path to their own income as we prepare for our third edition."
          />
          <Reveal
            delay={1}
            className={cn(
              panelVariants({ tone: "card", padding: "none" }),
              "mx-auto mt-10 max-w-3xl px-6 py-10 sm:px-10 sm:py-12 lg:mt-12",
            )}
          >
            <SupportContribution />
          </Reveal>
        </Container>
      </Section>
    </>
  );
}
