import { Suspense } from "react";

import { PageLoading } from "@/components/shared/page-loading";
import { RequirePermission } from "@/components/shared/require-permission";

import { ApplicationsPage } from "./applications-page";

export const metadata = { title: "Admissions" };

/* The filters and page number are in the address: read inside Suspense so the shell stays instant. */
export default function Page() {
  return (
    <RequirePermission permission="academy.applications.read">
      <Suspense fallback={<PageLoading />}>
        <ApplicationsPage />
      </Suspense>
    </RequirePermission>
  );
}
