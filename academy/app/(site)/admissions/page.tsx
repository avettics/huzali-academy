import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import { IntakePanel } from "@/components/admissions/intake-card";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { Reveal } from "@/components/motion/reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { SectionIntro } from "@/components/layout/section-intro";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import {
  getActiveIntakes,
  getApplicationForm,
  type PublicIntake,
} from "@/lib/admissions";
import { coursesIndexHref } from "@/lib/courses";
import { cn } from "@/lib/utils";

/*
 * Admissions: the page every "Apply Now" leads to. When intakes are taking
 * applications (as the API reports them: published, within their dates,
 * with a programme that is open and has a registration fee) it lists them
 * with their programmes and fees, and how applying works; each leads to
 * its form on /apply. Otherwise it keeps the version-1 text, so nothing
 * here ever suggests applications are open when they are not. Nothing is
 * hardcoded: every date, programme and fee comes from the admin portal.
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
          <Suspense fallback={<IntakesLoading />}>
            <AdmissionsContent />
          </Suspense>
        </Container>
      </Section>
    </>
  );
}

async function AdmissionsContent() {
  // Intakes open and close by date: always rendered per request.
  await connection();
  const [form, intakes] = await Promise.all([
    getApplicationForm(),
    getActiveIntakes(),
  ]);
  const open =
    form.ok && form.data.available && intakes.ok && intakes.data.length > 0
      ? intakes.data
      : null;
  return open ? <OpenIntakes intakes={open} /> : <NotYetOpen />;
}

/* Applicants see the steps as the system runs them; no requirements, schedules or policies are stated. */
const STEPS = [
  {
    title: "Choose a programme",
    text: "Pick an open intake and programme.",
  },
  {
    title: "Send your details",
    text: "Name, phone and email. No account needed.",
  },
  {
    title: "Pay the registration fee",
    text: "Pay securely online. Paying doesn’t guarantee admission.",
  },
  {
    title: "Hear from us",
    text: "Keep your reference. We’ll review your application and contact you.",
  },
];

function OpenIntakes({ intakes }: { intakes: PublicIntake[] }) {
  return (
    <div className="flex flex-col gap-16 lg:gap-20">
      <div>
        <SectionIntro
          align="center"
          title="Now taking applications"
          titleId="open-intakes-title"
        />
        <Stagger as="ul" className="mt-10 flex flex-col gap-6 lg:mt-12">
          {intakes.map((intake) => (
            <StaggerItem as="li" key={intake.slug}>
              <IntakePanel intake={intake} />
            </StaggerItem>
          ))}
        </Stagger>
      </div>

      <div>
        <SectionIntro
          align="center"
          title="How to apply"
          titleId="how-to-apply-title"
        />
        {/* The Partnerships card on white: same Card, classes and stagger. */}
        <Stagger
          as="ol"
          className="mt-10 grid auto-rows-fr gap-4 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4 lg:gap-6"
        >
          {STEPS.map((step, index) => (
            <StaggerItem as="li" key={step.title}>
              <Card
                size="sm"
                className="h-full rounded-xl bg-surface-alt ring-0"
              >
                <CardContent className="lg:px-6 lg:py-2">
                  <p className="text-xs font-semibold tracking-[0.2em] text-primary-hover uppercase">
                    Step {index + 1}
                  </p>
                  <h3 className="mt-3 font-heading text-xl font-semibold tracking-tight text-foreground lg:text-2xl">
                    {step.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground lg:text-[15px]">
                    {step.text}
                  </p>
                </CardContent>
              </Card>
            </StaggerItem>
          ))}
        </Stagger>
        <Reveal className="mt-10 flex flex-col gap-3 sm:flex-row sm:justify-center sm:gap-4 lg:mt-12">
          <Link
            href={coursesIndexHref}
            className={cn(
              buttonVariants({
                variant: "outline",
                size: "cta",
                className: actionClassName,
              }),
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
      </div>
    </div>
  );
}

/* Version 1, unchanged: shown while no intake is taking applications (or intakes can't be loaded). */
function NotYetOpen() {
  return (
    <>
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
    </>
  );
}

function IntakesLoading() {
  return (
    <div
      role="status"
      aria-label="Loading intakes"
      className="mx-auto flex max-w-3xl flex-col gap-4"
    >
      <div className="mx-auto h-8 w-2/3 animate-pulse rounded bg-muted" />
      <div className="mt-4 h-48 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}
