import { RequirePermission } from "@/components/shared/require-permission";

import { ProgrammesPage } from "./programmes-page";

export const metadata = { title: "Programmes" };

export default function Page() {
  return (
    <RequirePermission permission="academy.programmes.manage">
      <ProgrammesPage />
    </RequirePermission>
  );
}
