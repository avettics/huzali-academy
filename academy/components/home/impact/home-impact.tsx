import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { ImpactPanel } from "@/components/impact/impact-panel";
import { impact } from "@/lib/impact";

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
          description={impact.summary}
        />

        <ImpactPanel className="mt-10 lg:mt-12" />
      </Container>
    </Section>
  );
}
