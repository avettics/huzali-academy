import type { Metadata } from "next";
import { Award } from "lucide-react";

import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/layout/panel";
import { Section } from "@/components/layout/section";
import { Reveal } from "@/components/motion/reveal";

/*
 * Our Awards. No award information has been confirmed yet, so the page says
 * so plainly: no awards, dates or awarding organisations are named. Kept out
 * of search results until real content replaces the placeholder.
 */

const description =
  "Recognition of Huzali Academy’s work will be shared here once confirmed.";

export const metadata: Metadata = {
  title: "Our Awards",
  description,
  robots: { index: false, follow: true },
};

export default function AwardsPage() {
  return (
    <>
      <PageHeader
        title="Our Awards"
        description="Recognition of the Academy’s work and the achievements it celebrates."
      />

      <Section spacing="compact" aria-labelledby="awards-coming-soon-title">
        <Container>
          <Reveal className="mx-auto max-w-2xl">
            <Panel
              padding="spacious"
              className="flex flex-col items-center gap-4 text-center"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-background text-primary ring-1 ring-border">
                <Award aria-hidden="true" className="size-6" />
              </span>
              <h2
                id="awards-coming-soon-title"
                className="font-heading text-2xl font-semibold tracking-tight text-balance"
              >
                Awards will be shared here soon
              </h2>
              <p className="max-w-md text-base leading-relaxed text-pretty text-muted-foreground">
                We’ll add the recognition Huzali Academy receives once the
                details are confirmed.
              </p>
            </Panel>
          </Reveal>
        </Container>
      </Section>
    </>
  );
}
