import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import {
  IntakePanel,
  IntakePanelSkeleton,
} from "@/components/admissions/intake-card";
import { Container } from "@/components/layout/container";
import { FeatureCard } from "@/components/layout/feature-card";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/layout/panel";
import { Section } from "@/components/layout/section";
import { Reveal } from "@/components/motion/reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { SectionIntro } from "@/components/layout/section-intro";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  availabilityOf,
  getApplicationForm,
  getIntakes,
  type PublicIntake,
} from "@/lib/admissions";
import { onlineFeaturesEnabled } from "@/lib/api/client";
import { coursesIndexHref } from "@/lib/courses";
import { cn } from "@/lib/utils";

/*
 * Admissions: the page every "Apply Now" leads to. It lists the intakes the
 * API makes public, each in the same card whether applications are open,
 * upcoming, full or closed; only an open one leads to its form on /apply.
 * Nothing about an intake is hardcoded: every name, date, programme and fee
 * comes from the admin portal. How to apply is part of the static
 * page and shows even when intakes can't be loaded.
 */

const description =
  "Your journey into beauty begins here. Explore our courses and learn how to take the next step towards joining Huzali Academy.";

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

      <Section
        spacing="compact"
        aria-label="Admissions information"
        className="bg-background"
      >
        <Container className="flex flex-col gap-16 lg:gap-20">
          <Suspense fallback={<IntakesLoading />}>
            <Intakes />
          </Suspense>
          <HowToApply />
        </Container>
      </Section>
    </>
  );
}

async function Intakes() {
  // Intakes open and close by date: always rendered per request.
  await connection();
  const [form, intakes] = await Promise.all([
    getApplicationForm(),
    getIntakes(),
  ]);
  if (!intakes.ok) return <NoIntakes failed={onlineFeaturesEnabled} />;
  // "Apply now" is never offered while the form itself is unavailable.
  const formReady = form.ok && form.data.available;
  const shown = intakes.data.filter(
    (intake) => formReady || availabilityOf(intake) !== "open",
  );
  if (shown.length === 0) return <NoIntakes />;
  return <IntakeList intakes={shown} />;
}

function IntakeList({ intakes }: { intakes: PublicIntake[] }) {
  const allOpen = intakes.every((i) => availabilityOf(i) === "open");
  return (
    <div>
      <SectionIntro
        align="center"
        title={allOpen ? "Now taking applications" : "Our intakes"}
        titleId="intakes-title"
      />
      <Stagger as="ul" className="mt-10 flex flex-col gap-6 lg:mt-12">
        {intakes.map((intake) => (
          <StaggerItem as="li" key={intake.slug}>
            <IntakePanel intake={intake} />
          </StaggerItem>
        ))}
      </Stagger>
    </div>
  );
}

/* No intake to show; or, when `failed`, they couldn't be loaded, which is never presented as "none". */
function NoIntakes({ failed = false }: { failed?: boolean }) {
  return (
    <Reveal className="mx-auto max-w-2xl">
      <Panel padding="spacious" className="text-center">
        <h2 className="font-heading text-2xl font-semibold tracking-tight text-balance text-foreground">
          {failed ? "Intakes couldn’t load" : "No intake is open right now"}
        </h2>
        <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-pretty text-muted-foreground">
          {failed
            ? "Please try again in a few minutes, or contact the Academy."
            : "Details about upcoming intakes, training schedules, fees and the application process will be shared as they become available."}
        </p>
      </Panel>
    </Reveal>
  );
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

function HowToApply() {
  return (
    <div>
      <SectionIntro
        align="center"
        title="How to apply"
        titleId="how-to-apply-title"
      />
      {/* The site's shared FeatureCard, with the step number as eyebrow. */}
      <Stagger
        as="ol"
        className="mt-10 grid auto-rows-fr gap-4 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4 lg:gap-6"
      >
        {STEPS.map((step, index) => (
          <StaggerItem as="li" key={step.title}>
            <FeatureCard
              eyebrow={`Step ${index + 1}`}
              title={step.title}
              description={step.text}
            />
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
  );
}

/* The shape of the heading and one intake card (IntakePanel). */
function IntakesLoading() {
  return (
    <div role="status" aria-label="Loading intakes">
      <Skeleton className="mx-auto h-9 w-56 lg:h-10" />
      <div className="mt-10 lg:mt-12">
        <IntakePanelSkeleton />
      </div>
    </div>
  );
}
