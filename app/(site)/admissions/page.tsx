import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { Reveal } from "@/components/motion/reveal";
import { buttonVariants } from "@/components/ui/button";
import { coursesIndexHref } from "@/lib/courses";
import { cn } from "@/lib/utils";

/*
 * Admissions (version 1): the informational page every "Apply Now" leads to
 * (/apply redirects here). The Page Header and one section, then the site
 * layout's shared Support & Apply CTA. Online applications, intakes and
 * payments do not exist yet, so nothing here may state requirements, fees,
 * dates, schedules or deadlines, or suggest that applications are open.
 */

const description =
  "Your journey into beauty begins here. Explore our courses and learn how to take the next step towards joining Huzali Beauty Academy.";

export const metadata: Metadata = {
  title: "Admissions",
  description,
};

const actionClassName = "w-full sm:w-auto";

export default function AdmissionsPage() {
  return (
    <>
      <PageHeader
        title="Admissions"
        description="How to take the next step towards joining Huzali."
      />

      {/* The shared CTA below is also white: no doubled bottom padding. */}
      <Section
        spacing="compact"
        aria-label="Admissions information"
        className="bg-background pb-0 sm:pb-0 lg:pb-0"
      >
        <Container>
          <Reveal
            as="p"
            delay={1}
            className="mx-auto max-w-lg text-center text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg"
          >
            Details about upcoming intakes, training schedules, fees and the
            application process will be shared as they become available.
          </Reveal>

          <Reveal
            delay={2}
            className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center sm:gap-4"
          >
            <Link
              href={coursesIndexHref}
              className={cn(
                buttonVariants({ size: "cta", className: actionClassName }),
              )}
            >
              Explore Courses
              <ArrowRight aria-hidden="true" />
            </Link>
            <Link
              href="/contact"
              className={cn(
                buttonVariants({
                  variant: "outline",
                  size: "cta",
                  className: actionClassName,
                }),
              )}
            >
              Contact the Academy
              <ArrowRight aria-hidden="true" />
            </Link>
          </Reveal>
        </Container>
      </Section>
    </>
  );
}
