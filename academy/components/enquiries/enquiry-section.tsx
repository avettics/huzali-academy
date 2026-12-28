import { connection } from "next/server";
import { Suspense } from "react";

import { textLinkClassName } from "@/components/layout/page-body";
import { Reveal } from "@/components/motion/reveal";
import { EnquiryForm } from "@/components/enquiries/enquiry-form";
import { getApplicationForm } from "@/lib/admissions";
import { contactEmail } from "@/lib/contact";
import { panelVariants } from "@/components/layout/panel";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/*
 * The enquiry form on a cream panel. It needs the current privacy notice
 * (set in the admin's settings), read per request; until one is set, or if
 * the API can't be reached, visitors are pointed to the email address.
 */

type Props = {
  kind: "partnership" | "contact";
  organisationTypes?: string[];
};

export function EnquirySection({
  className,
  ...props
}: Props & {
  /* Replaces the default centred width, e.g. inside a two-column layout. */
  className?: string;
}) {
  return (
    <Reveal
      className={cn(
        panelVariants({ padding: "spacious" }),
        className ?? "mx-auto max-w-3xl",
      )}
    >
      <Suspense fallback={<FormLoading />}>
        <LoadedForm {...props} />
      </Suspense>
    </Reveal>
  );
}

async function LoadedForm({ kind, organisationTypes }: Props) {
  await connection();
  const form = await getApplicationForm();
  if (!form.ok || !form.data.available) {
    return (
      <p className="text-center text-base leading-relaxed text-muted-foreground">
        Email us at{" "}
        <a href={contactEmail.href} className={textLinkClassName}>
          {contactEmail.display}
        </a>{" "}
        and we’ll get back to you.
      </p>
    );
  }
  return (
    <EnquiryForm
      kind={kind}
      privacyNotice={form.data.privacyNotice}
      organisationTypes={organisationTypes}
    />
  );
}

function FormLoading() {
  return (
    <div
      role="status"
      aria-label="Loading the form"
      className="flex flex-col gap-6"
    >
      <div className="grid gap-6 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-11" />
        ))}
      </div>
      <Skeleton className="h-32" />
    </div>
  );
}
