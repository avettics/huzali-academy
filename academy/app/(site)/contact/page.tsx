import type { Metadata } from "next";
import { Mail, Phone } from "lucide-react";

import { Container } from "@/components/layout/container";
import { textLinkClassName } from "@/components/layout/page-body";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { EnquirySection } from "@/components/enquiries/enquiry-section";
import { contactEmail, contactPhone } from "@/lib/contact";
import { cn } from "@/lib/utils";

/*
 * Contact: the Page Header, then the verified phone number and email
 * address (lib/contact.ts), a message form (lands in the admin's
 * Enquiries), then the site layout's shared CTA.
 */

const description =
  "Have a question about Huzali Beauty Academy, its training programmes or ways to support our mission? We'd love to hear from you.";

export const metadata: Metadata = {
  title: "Contact",
  description,
};

const methods = [
  { label: "Phone", icon: Phone, ...contactPhone },
  { label: "Email", icon: Mail, ...contactEmail },
];

export default function ContactPage() {
  return (
    <>
      <PageHeader
        title="Let's connect."
        description="Questions about our training or our mission? Get in touch."
        artwork="minimal"
      />

      {/* The shared CTA below is also white: no doubled bottom padding. */}
      <Section
        spacing="compact"
        aria-label="Contact details"
        className="bg-background pb-0 sm:pb-0 lg:pb-0"
      >
        <Container>
          <Reveal
            as="ul"
            delay={2}
            className="flex flex-col items-center gap-8 text-center sm:flex-row sm:justify-center sm:gap-16"
          >
            {methods.map(({ label, icon: Icon, display, href }) => (
              <li key={label} className="flex flex-col items-center">
                <Icon className="size-6 text-primary" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-foreground">
                  {label}
                </p>
                {/* At least 44px tall, for touch. */}
                <a
                  href={href}
                  className={cn(
                    textLinkClassName,
                    "inline-flex min-h-11 items-center px-2 text-base sm:text-lg",
                  )}
                >
                  {display}
                </a>
              </li>
            ))}
          </Reveal>
        </Container>
      </Section>

      <Section
        spacing="compact"
        aria-labelledby="message-form-title"
        className="bg-background pb-0 sm:pb-0 lg:pb-0"
      >
        <Container>
          <SectionIntro
            align="center"
            title="Send us a message"
            titleId="message-form-title"
          />
          <div className="mt-10 lg:mt-12">
            <EnquirySection kind="contact" />
          </div>
        </Container>
      </Section>
    </>
  );
}
