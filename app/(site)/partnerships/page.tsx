import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  Camera,
  HeartHandshake,
  Landmark,
  MonitorSmartphone,
  Scissors,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";

import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/*
 * Partnerships: an open call. The categories are kinds of partner the
 * Academy invites, NOT existing or confirmed partners; don't present them
 * as such.
 */

const description =
  "Partner with Huzali Beauty Academy to expand access to practical beauty education and support the next generation of beauty professionals.";

export const metadata: Metadata = {
  title: "Partnerships",
  description,
};

type Category = {
  title: string;
  description: string;
  icon: LucideIcon;
};

const categories: Category[] = [
  {
    title: "NGOs & CBOs",
    description: "Beneficiary mobilisation and targeted access.",
    icon: Users,
  },
  {
    title: "Corporate & CSR",
    description: "Cohort and programme sponsorship.",
    icon: Building2,
  },
  {
    title: "Beauty Brands",
    description: "Products, masterclasses and technical exposure.",
    icon: Sparkles,
  },
  {
    title: "Salons, Spas & Hotels",
    description: "Internships, attachments and employment.",
    icon: Scissors,
  },
  {
    title: "Finance & Fintech",
    description: "Financial literacy and business readiness.",
    icon: Landmark,
  },
  {
    title: "Mentors & Counsellors",
    description: "Confidence, wellbeing and career direction.",
    icon: HeartHandshake,
  },
  {
    title: "Fashion, Media & Creatives",
    description: "Portfolios and industry exposure.",
    icon: Camera,
  },
  {
    title: "Technology Partners",
    description: "Digital operations and programme infrastructure.",
    icon: MonitorSmartphone,
  },
];

export default function PartnershipsPage() {
  return (
    <>
      <PageHeader
        title="Partnerships"
        description="Together, we expand access to beauty education."
        artwork="minimal"
      />

      {/* The shared CTA below is also white: no doubled bottom padding. */}
      <Section
        spacing="compact"
        aria-labelledby="call-for-partnerships-title"
        className="bg-background pb-0 sm:pb-0 lg:pb-0"
      >
        <Container>
          <SectionIntro
            align="center"
            title="Call for Partnerships"
            titleId="call-for-partnerships-title"
            description="We invite organisations, businesses and professionals to partner with us in empowering girls and young women through practical beauty education."
          />

          {/*
           * The homepage's card on white (Why Huzali): same Card, classes
           * and stagger, here in 1 / 2 / 4 columns of equal height.
           * Informational, not interactive: no hover, cursor or link.
           */}
          <Stagger
            as="ul"
            className="mt-10 grid auto-rows-fr gap-4 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4 lg:gap-6"
          >
            {categories.map(({ title, description, icon: Icon }) => (
              <StaggerItem as="li" key={title}>
                <Card
                  size="sm"
                  className="h-full rounded-xl bg-surface-alt ring-0"
                >
                  <CardContent className="lg:px-6 lg:py-2">
                    <Icon className="size-6 text-primary" aria-hidden="true" />
                    <h3 className="mt-3 font-heading text-xl font-semibold tracking-tight text-foreground lg:text-2xl">
                      {title}
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-pretty text-muted-foreground lg:text-[15px]">
                      {description}
                    </p>
                  </CardContent>
                </Card>
              </StaggerItem>
            ))}
          </Stagger>

          <Reveal
            as="p"
            className="mx-auto mt-10 max-w-lg text-center text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg lg:mt-12"
          >
            Our partnership model is flexible, from a single intervention to
            supporting an entire cohort.
          </Reveal>

          <Reveal delay={1} className="mt-8 flex justify-center">
            <Link
              href="/contact"
              className={cn(
                buttonVariants({ size: "cta", className: "w-full sm:w-auto" }),
              )}
            >
              Become a Partner
              <ArrowRight aria-hidden="true" />
            </Link>
          </Reveal>
        </Container>
      </Section>
    </>
  );
}
