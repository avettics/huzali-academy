import { Suspense } from "react";

import { RequirePermission } from "@/components/shared/require-permission";
import { Page as PageLayout } from "@/components/shared/page";
import { LoadingState } from "@/components/shared/states";

import { ApplicationsPage } from "./applications-page";

export const metadata = { title: "Admissions" };

/* The optional ?intake= filter is URL data: read inside Suspense so the shell stays instant. */
export default function Page({ searchParams }: PageProps<"/academy/admissions">) {
  return (
    <RequirePermission permission="academy.applications.read">
      <Suspense
        fallback={
          <PageLayout>
            <LoadingState />
          </PageLayout>
        }
      >
        <Filtered searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Filtered({ searchParams }: Pick<PageProps<"/academy/admissions">, "searchParams">) {
  const { intake } = await searchParams;
  return <ApplicationsPage intakeId={typeof intake === "string" ? intake : undefined} />;
}
