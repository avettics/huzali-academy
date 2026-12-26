import { RequirePermission } from "@/components/shared/require-permission";

import { EnquiriesPage } from "./enquiries-page";

export const metadata = { title: "Enquiries" };

export default function Page() {
  return (
    <RequirePermission permission="platform.enquiries.manage">
      <EnquiriesPage />
    </RequirePermission>
  );
}
