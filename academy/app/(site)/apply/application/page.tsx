import type { Metadata } from "next";

import { ApplicationStatus } from "@/components/admissions/application-status";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";

/* The applicant's own application, read in the browser with their access token. */
export const metadata: Metadata = {
  title: "Your application",
  robots: { index: false, follow: false },
};

export default function ApplicationPage() {
  return (
    <>
      <PageHeader title="Your application" description="Your reference, status and registration fee." />
      <Section spacing="compact" aria-label="Your application" className="bg-background">
        <Container>
          <div className="mx-auto max-w-2xl">
            <ApplicationStatus />
          </div>
        </Container>
      </Section>
    </>
  );
}
