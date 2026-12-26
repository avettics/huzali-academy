import { RequirePermission } from "@/components/shared/require-permission";

import { ApplicationDetailPage } from "./application-detail-page";

export const metadata = { title: "Application" };

export default function Page() {
  return (
    <RequirePermission permission="academy.applications.read">
      <ApplicationDetailPage />
    </RequirePermission>
  );
}
