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
import { Skeleton } from "@/components/ui/skeleton";
import {
  availabilityMessage,
  availabilityOf,
  getApplicationForm,
  getIntake,
  getIntakes,
  type PublicIntake,
} from "@/lib/admissions";
import { onlineFeaturesEnabled } from "@/lib/api/client";
import { coursesIndexHref } from "@/lib/courses";
import { cn } from "@/lib/utils";

/*
 * Apply. Offers only intakes the API reports as taking applications now:
 * none (a clear message and Contact), one (its form straight away) or
 * several (a choice, then the form via ?intake=slug). A link to an intake
 * that is upcoming, full or closed says so, with the way back to
 * Admissions. A failed load says so and is never presented as "no intakes".
 */

export const metadata: Metadata = {
  title: "Apply",
  description: "Apply to Huzali Academy.",
};

export default function ApplyPage({ searchParams }: PageProps<"/apply">) {
  // Online applications off (no API configured): the general admissions page.
  if (!onlineFeaturesEnabled) redirect("/admissions");
  return (
    <>
      <PageHeader
        title="Apply"
        description="Join the next intake at Huzali Academy."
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
    slug ? getIntake(slug) : getIntakes(),
  ]);
  if (!form.ok || !intakes.ok) return <Unavailable reason="error" />;

  const found = [intakes.data].flat().filter((intake) => intake !== null);
  const open = found.filter((intake) => availabilityOf(intake) === "open");
  if (slug && found.length === 0) return <Unavailable reason="ended" />;
  if (slug && open.length === 0) return <IntakeUnavailable intake={found[0]} />;
  if (!form.data.available || open.length === 0) {
    return <Unavailable reason="closed" />;
  }
  if (open.length === 1) {
    return (
      <IntakeForm intake={open[0]} privacyNotice={form.data.privacyNotice} />
    );
  }
  return <IntakeChoice intakes={open} />;
}

/* A direct link to an intake that can't be applied for now: which one, where it stands, and the way back. */
function IntakeUnavailable({ intake }: { intake: PublicIntake }) {
  return (
    <div className="text-center">
      <SectionIntro
        align="center"
        eyebrow={intake.name}
        title={availabilityMessage(intake)}
        titleId="apply-unavailable-title"
        description={
          availabilityOf(intake) === "upcoming"
            ? "Come back then to apply. See Admissions for its programmes and fees."
            : "See Admissions for other intakes, or contact us to hear about the next one."
        }
      />
      <Actions href="/admissions" label="Back to Admissions" />
    </div>
  );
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
      title: "This intake isn’t available",
      text: "See Admissions for our intakes, or contact us.",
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
      {reason === "ended" ? (
        <Actions href="/admissions" label="Back to Admissions" />
      ) : (
        <Actions href={coursesIndexHref} label="Explore Courses" />
      )}
    </div>
  );
}

function Actions({ href, label }: { href: string; label: string }) {
  return (
    <Reveal
      delay={2}
      className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center sm:gap-4"
    >
      <Link
        href={href}
        className={cn(buttonVariants({ size: "cta" }), "w-full sm:w-auto")}
      >
        {label}
        <ArrowRight aria-hidden="true" />
      </Link>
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
  );
}

/* The shape of an intake's summary and the first fields of its form. */
function ApplyLoading() {
  return (
    <div role="status" aria-label="Loading intakes">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="mt-4 h-8 w-2/3" />
      <Skeleton className="mt-3 h-4 w-1/2" />
      <div className="mt-8 flex flex-col gap-6">
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-3 h-11" />
          </div>
        ))}
        <Skeleton className="h-12 w-full rounded-(--radius-control) sm:w-44" />
      </div>
    </div>
  );
}
