import { RequirePermission } from "@/components/shared/require-permission";

import { AdministratorsPage } from "./administrators-page";

export const metadata = { title: "Administrators" };

export default function Page() {
  return (
    <RequirePermission permission="platform.users.manage">
      <AdministratorsPage />
    </RequirePermission>
  );
}
