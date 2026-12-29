import { Suspense } from "react";

import { PageLoading } from "@/components/shared/page-loading";
import { RequirePermission } from "@/components/shared/require-permission";

import { EnquiriesPage } from "./enquiries-page";

export const metadata = { title: "Enquiries" };

/* The filters and page number are in the address: read inside Suspense so the shell stays instant. */
export default function Page() {
  return (
    <RequirePermission permission="platform.enquiries.manage">
      <Suspense fallback={<PageLoading />}>
        <EnquiriesPage />
      </Suspense>
    </RequirePermission>
  );
}
