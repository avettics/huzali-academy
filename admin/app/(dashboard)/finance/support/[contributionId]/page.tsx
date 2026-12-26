import { RequirePermission } from "@/components/shared/require-permission";

import { ContributionDetailPage } from "./contribution-detail-page";

export const metadata = { title: "Contribution" };

export default function Page() {
  return (
    <RequirePermission permission="platform.support.manage">
      <ContributionDetailPage />
    </RequirePermission>
  );
}
