import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { textLinkClassName } from "@/components/layout/page-body";
import { buttonVariants } from "@/components/ui/button";
import { contactEmail } from "@/lib/contact";
import { cn } from "@/lib/utils";

/*
 * The contribution panel on /support: the one place a contribution is made.
 *
 * Online contributions are not available yet, so it invites visitors to
 * contact the Academy. When Support Payments is released this panel renders
 * that branch's SupportForm whenever the API reports contributions as open,
 * and falls back to exactly this content when they are not: the page and
 * every Support the Academy button stay, only the form comes and goes.
 * No API or payment code is loaded here.
 */
export function SupportContribution() {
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
