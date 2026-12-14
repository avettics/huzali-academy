import { RequirePermission } from "@/components/shared/require-permission";

import { LocationsPage } from "./locations-page";

export const metadata = { title: "Locations" };

export default function Page() {
  return (
    <RequirePermission permission="academy.locations.manage">
      <LocationsPage />
    </RequirePermission>
  );
}
