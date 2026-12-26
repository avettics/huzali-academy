import { RequirePermission } from "@/components/shared/require-permission";

import { AdministratorsPage } from "./administrators-page";

export const metadata = { title: "Users" };

export default function Page() {
  return (
    <RequirePermission permission="platform.users.manage">
      <AdministratorsPage />
    </RequirePermission>
  );
}
