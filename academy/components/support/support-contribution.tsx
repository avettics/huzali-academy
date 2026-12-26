import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowRight } from "lucide-react";

import { textLinkClassName } from "@/components/layout/page-body";
import { SupportForm } from "@/components/support/support-form";
import { buttonVariants } from "@/components/ui/button";
import { contactEmail } from "@/lib/contact";
import { getSupportForm } from "@/lib/support";
import { cn } from "@/lib/utils";

/*
 * The contribution panel on /support: the one place a contribution is made.
 *
 * The page around it is static and always shown. This panel asks the API,
 * per request, whether online contributions are on:
 * - on: the contribution form (and, after checkout, the confirmation);
 * - off, or the API unreachable or slow: the invitation to contact the
 *   Academy below, which is also what renders while the answer streams in.
 * So the page and every Support the Academy button stay; only the form
 * comes and goes.
 */
export function SupportContribution() {
  return (
    <Suspense fallback={<ContributionsUnavailable />}>
      <LiveContribution />
    </Suspense>
  );
}

async function LiveContribution() {
  await connection();
  const form = await getSupportForm();
  if (!form.ok) return <ContributionsUnavailable />;
  // The form also shows a returning contributor's confirmation, even if
  // contributions were switched off meanwhile.
  return (
    <SupportForm
      settings={form.data}
      unavailable={<ContributionsUnavailable />}
    />
  );
}

function ContributionsUnavailable() {
  return (
    <div className="flex flex-col items-center text-center">
      <h3 className="font-heading text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground">
        Online contributions are coming soon
      </h3>
      <p className="mt-3 max-w-xl text-base leading-relaxed text-pretty text-muted-foreground">
        We aren’t taking contributions online yet. To support the Academy,
        contact us and we’ll gladly talk about how you can help, or email{" "}
        <a href={contactEmail.href} className={textLinkClassName}>
          {contactEmail.display}
        </a>
        .
      </p>
      <div className="mt-8 flex w-full max-w-sm flex-col gap-3 sm:max-w-none sm:w-auto sm:flex-row sm:justify-center sm:gap-4">
        <Link
          href="/contact"
          className={cn(
            buttonVariants({ size: "cta", className: "w-full sm:w-auto" }),
          )}
        >
          Contact Us
          <ArrowRight aria-hidden="true" />
        </Link>
        <Link
          href="/partnerships"
          className={cn(
            buttonVariants({
              variant: "outline",
              size: "cta",
              className: "w-full sm:w-auto",
            }),
          )}
        >
          Partner With Us
        </Link>
      </div>
    </div>
  );
}
