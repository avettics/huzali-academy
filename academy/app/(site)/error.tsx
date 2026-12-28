"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* A page that failed to show, inside the site's header and footer; laid out like the 404 page. */
export default function SiteError({ retry }: { retry: () => void }) {
  return (
    <Section spacing="spacious" aria-labelledby="error-title">
      <Container className="text-center">
        <div role="alert">
          <SectionIntro
            align="center"
            headingLevel={1}
            title="Something went wrong"
            titleId="error-title"
            description="This page couldn’t load. Please try again, or contact the Academy if it keeps happening."
          />
        </div>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center sm:gap-4">
          <Button
            size="cta"
            onClick={() => retry()}
            className="w-full sm:w-auto"
          >
            Try again
          </Button>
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
        </div>
      </Container>
    </Section>
  );
}
