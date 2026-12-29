import { Suspense } from "react";

import { PageLoading } from "@/components/shared/page-loading";
import { RequirePermission } from "@/components/shared/require-permission";

import { SupportPage } from "./support-page";

export const metadata = { title: "Support payments" };

/* The filters and page number are in the address: read inside Suspense so the shell stays instant. */
export default function Page() {
  return (
    <RequirePermission permission="platform.support.manage">
      <Suspense fallback={<PageLoading />}>
        <SupportPage />
      </Suspense>
    </RequirePermission>
  );
}
