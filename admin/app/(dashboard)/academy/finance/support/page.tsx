import { RequirePermission } from "@/components/shared/require-permission";

import { SupportPage } from "./support-page";

export const metadata = { title: "Support payments" };

export default function Page() {
  return (
    <RequirePermission permission="platform.support.manage">
      <SupportPage />
    </RequirePermission>
  );
}
