import { SparklesIcon } from "lucide-react";

import { Page, PageHeader } from "@/components/shared/page";
import { EmptyState } from "@/components/shared/states";

export const metadata = { title: "Beauty" };

/*
 * Huzali Beauty is not built yet: this page only says so. There is no
 * Beauty data, API or permission behind it, and its other sidebar items are
 * shown as unavailable rather than linked.
 */
export default function BeautyOverviewPage() {
  return (
    <Page>
      <PageHeader title="Huzali Beauty" description="Bookings, services, professionals and customers." />
      <EmptyState
        icon={SparklesIcon}
        title="Coming soon"
        description="Huzali Beauty will be managed here: bookings, services, professionals, customers, schedules, finance and enquiries. Nothing needs setting up yet."
      />
    </Page>
  );
}
