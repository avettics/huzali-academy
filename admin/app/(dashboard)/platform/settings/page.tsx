import { RequirePermission } from "@/components/shared/require-permission";

import { SettingsPage } from "./settings-page";

export const metadata = { title: "Settings" };

export default function Page() {
  return (
    <RequirePermission permission="platform.settings.manage">
      <SettingsPage />
    </RequirePermission>
  );
}
