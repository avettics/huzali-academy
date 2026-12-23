import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { Container } from "@/components/layout/container";
import { textLinkClassName } from "@/components/layout/page-body";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { SupportForm } from "@/components/support/support-form";
import { contactEmail } from "@/lib/contact";
import { getSupportForm } from "@/lib/support";

/*
 * Support: a one-off contribution to the Academy. Whether contributions
 * are taken, the amounts and the optional message come from the admin's
 * settings, read per request. Checkout returns here with ?reference=…,
 * and the form shows the result the API confirms.
 */

const description =
  "Support practical beauty education for girls and young women at Huzali Beauty Academy.";

export const metadata: Metadata = {
  title: "Support the Academy",
  description,
};

export default function SupportPage() {
  return (
    <>
      <PageHeader
        title="Support the Academy"
        description="Help create opportunities through beauty education."
        artwork="minimal"
      />

      {/* The shared CTA below is also white: no doubled bottom padding. */}
      <Section
        spacing="compact"
        aria-labelledby="support-form-title"
        className="bg-background pb-0 sm:pb-0 lg:pb-0"
      >
        <Container>
          <SectionIntro
            align="center"
            title="Make a contribution"
            titleId="support-form-title"
            description="Your contribution helps girls and young women gain practical skills, confidence and a path to their own income."
          />
          <div className="mt-10 lg:mt-12">
            <Reveal className="mx-auto max-w-3xl rounded-xl bg-surface-alt p-6 sm:p-8 lg:p-10">
              <Suspense fallback={<FormLoading />}>
                <LoadedForm />
              </Suspense>
            </Reveal>
          </div>
        </Container>
      </Section>
    </>
  );
}

async function LoadedForm() {
  await connection();
  const form = await getSupportForm();
  const unavailable = (
    <p className="text-center text-base leading-relaxed text-muted-foreground">
      We aren’t taking contributions online right now. To support the Academy,
      email us at{" "}
      <a href={contactEmail.href} className={textLinkClassName}>
        {contactEmail.display}
      </a>
      .
    </p>
  );
  if (!form.ok) return unavailable;
  return <SupportForm settings={form.data} unavailable={unavailable} />;
}

function FormLoading() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-11 animate-pulse rounded-lg bg-background"
          />
        ))}
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        {[0, 1].map((i) => (
          <div
            key={i}
            className="h-11 animate-pulse rounded-lg bg-background"
          />
        ))}
      </div>
    </div>
  );
}
