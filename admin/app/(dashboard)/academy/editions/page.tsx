import { RequirePermission } from "@/components/shared/require-permission";

import { EditionsPage } from "./editions-page";

export const metadata = { title: "Editions" };

export default function Page() {
  return (
    <RequirePermission permission="academy.editions.manage">
      <EditionsPage />
    </RequirePermission>
  );
}
