import { Suspense } from "react";

import { PageLoading } from "@/components/shared/page-loading";
import { RequirePermission } from "@/components/shared/require-permission";

import { EnrollmentsPage } from "./enrollments-page";

export const metadata = { title: "Students" };

/* The filters and page number are in the address: read inside Suspense so the shell stays instant. */
export default function Page() {
  return (
    <RequirePermission permission="academy.enrollments.manage">
      <Suspense fallback={<PageLoading />}>
        <EnrollmentsPage />
      </Suspense>
    </RequirePermission>
  );
}
