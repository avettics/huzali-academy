import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Mail, Phone } from "lucide-react";

import { Container } from "@/components/layout/container";
import {
  arrowLinkClassName,
  textLinkClassName,
} from "@/components/layout/page-body";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { EnquirySection } from "@/components/enquiries/enquiry-section";
import { contactEmail, contactPhone } from "@/lib/contact";
import { cn } from "@/lib/utils";

/*
 * Contact: the Page Header, then one section. On large screens the
 * verified phone and email (lib/contact.ts) and pointers to the right page
 * for partnerships and admissions sit on the left, beside the message form
 * (it lands in the admin's Enquiries); on small screens they stack, details
 * first. No shared closing CTA on this page (ClosingCtaGate).
 */

const description =
  "Have a question about Huzali Academy, its training programmes or ways to support our mission? We'd love to hear from you.";

export const metadata: Metadata = {
  title: "Contact",
  description,
};

const methods = [
  { label: "Phone", icon: Phone, ...contactPhone },
  { label: "Email", icon: Mail, ...contactEmail },
];

const pointers = [
  { label: "Become a partner", href: "/partnerships/become-a-partner" },
  { label: "Apply for a course", href: "/admissions" },
];

export default function ContactPage() {
  return (
    <>
      <PageHeader
        title="Let's connect."
        description="Questions about our training or our mission? Get in touch."
        artwork="minimal"
      />

      <Section
        spacing="compact"
        aria-labelledby="contact-title"
        className="bg-background"
      >
        <Container>
          <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            <div>
              <SectionIntro
                title="Get in touch"
                titleId="contact-title"
                description="Call or email us, or send a message and we’ll reply by email."
              />
              <Reveal as="ul" delay={2} className="mt-8 flex flex-col gap-6">
                {methods.map(({ label, icon: Icon, display, href }) => (
                  <li key={label} className="flex items-start gap-4">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/8 text-primary">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold text-foreground">
                        {label}
                      </span>
                      {/* At least 44px tall, for touch. */}
                      <a
                        href={href}
                        className={cn(
                          textLinkClassName,
                          "inline-flex min-h-11 items-center text-base break-all sm:text-lg",
                        )}
                      >
                        {display}
                      </a>
                    </span>
                  </li>
                ))}
              </Reveal>
              <Reveal
                as="ul"
                delay={3}
                className="mt-8 flex flex-wrap gap-x-2 gap-y-2 border-t border-border pt-6 min-[380px]:gap-x-6 sm:gap-x-8"
              >
                {pointers.map(({ label, href }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className={cn(arrowLinkClassName, "max-[379px]:text-sm")}
                    >
                      {label}
                      <ArrowUpRight className="size-4" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </Reveal>
            </div>

            <div>
              <h2 className="sr-only">Send us a message</h2>
              <EnquirySection kind="contact" className="w-full" />
            </div>
          </div>
        </Container>
      </Section>
    </>
  );
}
