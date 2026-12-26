import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageBody, textLinkClassName } from "@/components/layout/page-body";
import { PageHeader } from "@/components/layout/page-header";
import { onlineFeaturesEnabled } from "@/lib/api/client";
import { contactEmail, contactPhone } from "@/lib/contact";

/*
 * Privacy notice: describes what the website's forms actually collect and
 * how the system uses it (applications, payments, enquiries). DRAFT: it
 * needs review by the Academy and a legal adviser before launch. When the
 * text changes materially, publish a new notice version in the admin's
 * settings so forms record which version people saw.
 */

const description =
  "How Huzali Academy collects, uses and protects the personal information you share through this website.";

export const metadata: Metadata = {
  title: "Privacy notice",
  description,
};

const headingClassName =
  "pt-4 font-heading text-2xl font-semibold tracking-tight text-foreground";
const listClassName = "list-disc space-y-2 pl-6";

export default function PrivacyNoticePage() {
  // A draft: published only with the online features (see lib/api/client.ts).
  if (!onlineFeaturesEnabled) notFound();
  return (
    <>
      <PageHeader
        title="Privacy notice"
        description="How we use the information you share with us."
        artwork="minimal"
      />

      <PageBody endsPage>
        <p>
          Huzali Academy (“we”, “us”) respects your privacy. This notice
          explains what personal information we collect through this website,
          why we collect it and the choices you have. We handle personal
          information in line with Kenya’s Data Protection Act, 2019.
        </p>

        <h2 className={headingClassName}>What we collect</h2>
        <ul className={listClassName}>
          <li>
            <strong className="text-foreground">When you apply:</strong> your
            full name, phone number and email address, and the intake and
            programme you choose.
          </li>
          <li>
            <strong className="text-foreground">When you pay:</strong> the
            amount, the payment method and the payment reference. Payments are
            handled by our payment provider; we do not receive or store your
            full card details or mobile money PIN.
          </li>
          <li>
            <strong className="text-foreground">
              When you support the Academy:
            </strong>{" "}
            your full name and email address, the amount you give, the payment
            method, the payment reference and the confirmation from our payment
            provider, including any refund. You don’t need an account to
            contribute.
          </li>
          <li>
            <strong className="text-foreground">
              When you contact us or ask to partner:
            </strong>{" "}
            your name, email address, your phone number if you give it, your
            organisation (for partnerships) and your message.
          </li>
          <li>
            <strong className="text-foreground">Technical information:</strong>{" "}
            to protect our forms from abuse we briefly keep a scrambled (hashed)
            form of your network address, not the address itself.
          </li>
        </ul>

        <h2 className={headingClassName}>How we use it</h2>
        <ul className={listClassName}>
          <li>To review your application and contact you about it.</li>
          <li>To confirm your payments and keep accurate financial records.</li>
          <li>
            To confirm and acknowledge your contribution, record any refund and
            answer your questions about it.
          </li>
          <li>To reply to your message or partnership request.</li>
          <li>To keep our website and records secure.</li>
        </ul>
        <p>
          We do not sell your personal information or use it for advertising.
        </p>

        <h2 className={headingClassName}>Who can see it</h2>
        <p>
          Only authorised Academy staff can see your information, and only what
          their role needs. Our payment provider and the companies that host our
          website and database process it on our behalf, under their own
          security and confidentiality obligations.
        </p>

        <h2 className={headingClassName}>How long we keep it</h2>
        <p>
          We keep your information only as long as we need it for the purposes
          above, or as long as the law requires us to keep records such as
          financial records.
        </p>

        <h2 className={headingClassName}>Your rights</h2>
        <p>Under the Data Protection Act, you have the right to:</p>
        <ul className={listClassName}>
          <li>be told how your personal information is used;</li>
          <li>ask for a copy of the information we hold about you;</li>
          <li>ask us to correct information that is wrong or incomplete;</li>
          <li>
            ask us to delete information we no longer need, or object to how we
            use it.
          </li>
        </ul>
        <p>
          If you are not satisfied with our response, you may complain to the
          Office of the Data Protection Commissioner.
        </p>

        <h2 className={headingClassName}>Contact us</h2>
        <p>
          For any question about your personal information, email{" "}
          <a href={contactEmail.href} className={textLinkClassName}>
            {contactEmail.display}
          </a>{" "}
          or call{" "}
          <a href={contactPhone.href} className={textLinkClassName}>
            {contactPhone.display}
          </a>
          .
        </p>

        <h2 className={headingClassName}>Changes to this notice</h2>
        <p>
          We may update this notice. Each form shows the version that applies
          when you send it.
        </p>
      </PageBody>
    </>
  );
}
