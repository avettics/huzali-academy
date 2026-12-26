import { RequirePermission } from "@/components/shared/require-permission";

import { EnquiryDetailPage } from "./enquiry-detail-page";

export const metadata = { title: "Enquiry" };

export default function Page() {
  return (
    <RequirePermission permission="platform.enquiries.manage">
      <EnquiryDetailPage />
    </RequirePermission>
  );
}
