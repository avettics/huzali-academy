import type { Metadata } from "next";

import { EnquirySection } from "@/components/enquiries/enquiry-section";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { partnerCategories } from "@/lib/partnerships";

/*
 * Become a partner: the partnership request form, reached from the
 * Partnerships page. Requests land in the admin's Enquiries.
 */

const description =
  "Tell Huzali Beauty Academy about your organisation and how you would like to partner with us.";

export const metadata: Metadata = {
  title: "Become a partner",
  description,
};

export default function BecomeAPartnerPage() {
  return (
    <>
      <PageHeader
        title="Become a partner"
        description="Tell us about your organisation and how you’d like to work with us."
        artwork="minimal"
      />

      {/* The shared CTA below is also white: no doubled bottom padding. */}
      <Section
        spacing="compact"
        aria-label="Partnership request"
        className="bg-background pb-0 sm:pb-0 lg:pb-0"
      >
        <Container>
          <EnquirySection
            kind="partnership"
            organisationTypes={partnerCategories.map((c) => c.title)}
          />
        </Container>
      </Section>
    </>
  );
}
