import { connection } from "next/server";
import { Suspense } from "react";

import { SupportForm } from "@/components/support/support-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getSupportForm } from "@/lib/support";
import { DEFAULT_SUPPORT_SETTINGS } from "@/lib/support-format";

/*
 * The contribution panel on /support: the one place a contribution is made.
 *
 * The page around it is static. This panel asks the API, per request, for
 * the form's settings, with a skeleton of the form meanwhile. The form is
 * always shown: if the API is slow or unreachable it uses the default
 * amounts, and the form itself checks again before taking a contribution.
 */
export function SupportContribution() {
  return (
    <Suspense fallback={<SupportFormSkeleton />}>
      <LiveContribution />
    </Suspense>
  );
}

async function LiveContribution() {
  await connection();
  const form = await getSupportForm();
  return (
    <SupportForm settings={form.ok ? form.data : DEFAULT_SUPPORT_SETTINGS} />
  );
}

/* The form's own shape and spacing, so nothing jumps when it arrives. */
function SupportFormSkeleton() {
  return (
    <div role="status" aria-label="Loading the contribution form">
      <Skeleton className="mb-6 h-7.5 w-56 max-w-full" />
      <div className="flex flex-col gap-7">
        <div>
          <Skeleton className="h-5 w-20" />
          <Skeleton className="mt-2 h-4 w-60 max-w-full" />
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-13.5" />
            ))}
            <Skeleton className="col-span-full h-13.5" />
          </div>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i}>
              <Skeleton className="h-4 w-28" />
              <Skeleton className="mt-3 h-11" />
            </div>
          ))}
        </div>
        <div className="flex gap-3">
          <Skeleton className="size-4 shrink-0 rounded-sm" />
          <div className="flex-1">
            <Skeleton className="h-4 w-52 max-w-full" />
            <Skeleton className="mt-2 h-4 w-full max-w-md" />
          </div>
        </div>
        <div className="border-t border-border pt-6">
          <Skeleton className="h-12 w-full rounded-(--radius-control) sm:w-52" />
          <Skeleton className="mt-4 h-4 w-full max-w-lg" />
        </div>
      </div>
    </div>
  );
}
