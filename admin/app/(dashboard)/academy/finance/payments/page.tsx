import { RequirePermission } from "@/components/shared/require-permission";

import { PaymentsPage } from "./payments-page";

export const metadata = { title: "Registration payments" };

export default function Page() {
  return (
    <RequirePermission permission="academy.payments.manage">
      <PaymentsPage />
    </RequirePermission>
  );
}
