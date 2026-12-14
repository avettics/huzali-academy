import { RequirePermission } from "@/components/shared/require-permission";

import { IntakesPage } from "./intakes-page";

export const metadata = { title: "Intakes" };

export default function Page() {
  return (
    <RequirePermission permission="academy.intakes.manage">
      <IntakesPage />
    </RequirePermission>
  );
}
