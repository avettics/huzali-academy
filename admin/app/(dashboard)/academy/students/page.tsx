import { Suspense } from "react";

import { RequirePermission } from "@/components/shared/require-permission";
import { Page as PageLayout } from "@/components/shared/page";
import { LoadingState } from "@/components/shared/states";

import { EnrollmentsPage } from "./enrollments-page";

export const metadata = { title: "Students" };

/* The optional ?intake= filter is URL data: read inside Suspense so the shell stays instant. */
export default function Page({ searchParams }: PageProps<"/academy/students">) {
  return (
    <RequirePermission permission="academy.enrollments.manage">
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

async function Filtered({ searchParams }: Pick<PageProps<"/academy/students">, "searchParams">) {
  const { intake } = await searchParams;
  return <EnrollmentsPage intakeId={typeof intake === "string" ? intake : undefined} />;
}
