import { RequirePermission } from "@/components/shared/require-permission";

import { AuditPage } from "./audit-page";

export const metadata = { title: "Audit log" };

export default function Page() {
  return (
    <RequirePermission permission="platform.audit.read">
      <AuditPage />
    </RequirePermission>
  );
}
