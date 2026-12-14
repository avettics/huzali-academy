import { RequirePermission } from "@/components/shared/require-permission";

import { PaymentsPage } from "./payments-page";

export const metadata = { title: "Payments" };

export default function Page() {
  return (
    <RequirePermission permission="academy.payments.manage">
      <PaymentsPage />
    </RequirePermission>
  );
}
