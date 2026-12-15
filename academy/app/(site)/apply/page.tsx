import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";

import { ApplicationForm } from "@/components/admissions/application-form";
import { IntakeCard, IntakeSummary } from "@/components/admissions/intake-card";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { buttonVariants } from "@/components/ui/button";
import {
  getActiveIntake,
  getActiveIntakes,
  getApplicationForm,
  type PublicIntake,
} from "@/lib/admissions";
import { onlineFeaturesEnabled } from "@/lib/api/client";
import { coursesIndexHref } from "@/lib/courses";
import { cn } from "@/lib/utils";

/*
 * Apply. Shows only intakes the API reports as taking applications now:
 * none (a clear message and Contact), one (its form straight away) or
 * several (a choice, then the form via ?intake=slug). A failed load says so
 * and is never presented as "no intakes".
 */

export const metadata: Metadata = {
  title: "Apply",
  description: "Apply to Huzali Beauty Academy.",
};

export default function ApplyPage({ searchParams }: PageProps<"/apply">) {
  // Online applications off (no API configured): the general admissions page.
  if (!onlineFeaturesEnabled) redirect("/admissions");
  return (
    <>
      <PageHeader
        title="Apply"
        description="Join the next intake at Huzali Beauty Academy."
      />
      <Section
        spacing="compact"
        aria-label="Application"
        className="bg-background"
      >
        <Container>
          <div className="mx-auto max-w-2xl">
            <Suspense fallback={<ApplyLoading />}>
              <ApplyContent searchParams={searchParams} />
            </Suspense>
          </div>
        </Container>
      </Section>
    </>
  );
}

async function ApplyContent({
  searchParams,
}: {
  searchParams: PageProps<"/apply">["searchParams"];
}) {
  // Availability changes by the minute: always rendered per request.
  await connection();
  const requested = (await searchParams).intake;
  const slug = typeof requested === "string" ? requested : undefined;
  const [form, intakes] = await Promise.all([
    getApplicationForm(),
    getActiveIntakes(),
  ]);
  if (!form.ok || !intakes.ok) return <Unavailable reason="error" />;
  if (!form.data.available) return <Unavailable reason="closed" />;

  if (slug) {
    const one = await getActiveIntake(slug);
    if (!one.ok) return <Unavailable reason="error" />;
    if (!one.data) return <Unavailable reason="ended" />;
    return (
      <IntakeForm intake={one.data} privacyNotice={form.data.privacyNotice} />
    );
  }
  if (intakes.data.length === 0) return <Unavailable reason="closed" />;
  if (intakes.data.length === 1) {
    return (
      <IntakeForm
        intake={intakes.data[0]}
        privacyNotice={form.data.privacyNotice}
      />
    );
  }
  return <IntakeChoice intakes={intakes.data} />;
}

function IntakeForm({
  intake,
  privacyNotice,
}: {
  intake: PublicIntake;
  privacyNotice: { version: string; url: string };
}) {
  return (
    <div className="flex flex-col gap-8">
      <div>
        <IntakeSummary intake={intake} />
      </div>
      <ApplicationForm intake={intake} privacyNotice={privacyNotice} />
    </div>
  );
}

function IntakeChoice({ intakes }: { intakes: PublicIntake[] }) {
  return (
    <div>
      <SectionIntro title="Choose an intake" titleId="choose-intake-title" />
      <Stagger as="ul" className="mt-8 flex flex-col gap-4">
        {intakes.map((intake) => (
          <StaggerItem as="li" key={intake.slug}>
            <IntakeCard intake={intake} headingLevel="h3" />
          </StaggerItem>
        ))}
      </Stagger>
    </div>
  );
}

/* Same layout as the 404 page: centred intro, then the actions. */
function Unavailable({ reason }: { reason: "closed" | "ended" | "error" }) {
  const copy = {
    closed: {
      title: "Applications are closed",
      text: "No intake is open right now. Contact us to hear about the next one.",
    },
    ended: {
      title: "This intake is closed",
      text: "Check for another open intake, or contact us.",
    },
    error: {
      title: "Intakes couldn’t load",
      text: "Please try again in a few minutes.",
    },
  }[reason];
  return (
    <div className="text-center">
      <div role={reason === "error" ? "alert" : undefined}>
        <SectionIntro
          align="center"
          title={copy.title}
          titleId="apply-unavailable-title"
          description={copy.text}
        />
      </div>
      <Reveal
        delay={2}
        className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center sm:gap-4"
      >
        {reason === "ended" ? (
          <Link
            href="/apply"
            className={cn(buttonVariants({ size: "cta" }), "w-full sm:w-auto")}
          >
            See open intakes
            <ArrowRight aria-hidden="true" />
          </Link>
        ) : (
          <Link
            href={coursesIndexHref}
            className={cn(buttonVariants({ size: "cta" }), "w-full sm:w-auto")}
          >
            Explore Courses
            <ArrowRight aria-hidden="true" />
          </Link>
        )}
        <Link
          href="/contact"
          className={cn(
            buttonVariants({ variant: "outline", size: "cta" }),
            "w-full sm:w-auto",
          )}
        >
          Contact the Academy
          <ArrowRight aria-hidden="true" />
        </Link>
      </Reveal>
    </div>
  );
}

function ApplyLoading() {
  return (
    <div
      role="status"
      aria-label="Loading intakes"
      className="flex flex-col gap-4"
    >
      <div className="h-4 w-32 animate-pulse rounded bg-muted" />
      <div className="h-8 w-2/3 animate-pulse rounded bg-muted" />
      <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
      <div className="mt-6 h-11 animate-pulse rounded-(--radius-control) bg-muted" />
      <div className="h-11 animate-pulse rounded-(--radius-control) bg-muted" />
      <div className="h-11 animate-pulse rounded-(--radius-control) bg-muted" />
    </div>
  );
}
