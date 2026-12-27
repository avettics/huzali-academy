import { Container } from "@/components/layout/container";
import { Panel } from "@/components/layout/panel";
import { Section } from "@/components/layout/section";
import { Reveal } from "@/components/motion/reveal";

/*
 * A page awaiting content (Gallery, Our Awards): one minimal, centred
 * notice below the page's own header. Plain heading and sentence only: no
 * buttons, illustrations or decoration, and never invented content.
 */
export function ComingSoon({
  id,
  title,
  description,
}: {
  /** `id` for the heading, so the section can use `aria-labelledby`. */
  id: string;
  title: string;
  description: string;
}) {
  return (
    <Section spacing="compact" aria-labelledby={id}>
      <Container>
        <Reveal className="mx-auto max-w-2xl">
          <Panel padding="spacious" className="text-center">
            <h2
              id={id}
              className="font-heading text-2xl font-semibold tracking-tight text-balance text-foreground"
            >
              {title}
            </h2>
            <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-pretty text-muted-foreground">
              {description}
            </p>
          </Panel>
        </Reveal>
      </Container>
    </Section>
  );
}
