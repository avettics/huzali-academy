import { RequirePermission } from "@/components/shared/require-permission";

import { ProgrammeDetailPage } from "./programme-detail-page";

export const metadata = { title: "Programme" };

export default function Page() {
  return (
    <RequirePermission permission="academy.programmes.manage">
      <ProgrammeDetailPage />
    </RequirePermission>
  );
}
