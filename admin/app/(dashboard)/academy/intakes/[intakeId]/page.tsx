import { RequirePermission } from "@/components/shared/require-permission";

import { IntakeDetailPage } from "./intake-detail-page";

export const metadata = { title: "Intake" };

export default function Page() {
  return (
    <RequirePermission permission="academy.intakes.manage">
      <IntakeDetailPage />
    </RequirePermission>
  );
}
