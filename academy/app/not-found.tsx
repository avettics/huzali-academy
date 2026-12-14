import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { SiteShell } from "@/components/layout/site-shell";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Page not found",
};

/* The 404 page for unknown addresses, including unknown course slugs. */
export default function NotFound() {
  return (
    <SiteShell>
      <Section spacing="spacious" aria-labelledby="not-found-title">
        <Container className="text-center">
          <SectionIntro
            align="center"
            headingLevel={1}
            title="Page not found"
            titleId="not-found-title"
            description="The page you’re looking for doesn’t exist or has moved."
          />

          <Link
            href="/"
            className={cn(
              buttonVariants({
                size: "cta",
                className: "mt-8 w-full sm:w-auto",
              }),
            )}
          >
            <ArrowLeft aria-hidden="true" />
            Back to Home
          </Link>
        </Container>
      </Section>
    </SiteShell>
  );
}
