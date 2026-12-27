import type { Metadata } from "next";

import { ComingSoon } from "@/components/layout/coming-soon";
import { PageHeader } from "@/components/layout/page-header";

/*
 * Our Awards. No award information has been confirmed yet, so the page says
 * so plainly: no awards, dates or awarding organisations are named. Kept out
 * of search results until real content replaces the placeholder.
 */

const description =
  "Recognition of Huzali Academy’s work will be shared here once confirmed.";

export const metadata: Metadata = {
  title: "Our Awards",
  description,
  robots: { index: false, follow: true },
};

export default function AwardsPage() {
  return (
    <>
      <PageHeader
        title="Our Awards"
        description="Recognition of the Academy’s work and the achievements it celebrates."
      />

      <ComingSoon
        id="awards-coming-soon-title"
        title="Awards coming soon"
        description="Recognition and achievements earned by Huzali Academy will be shared here as they are confirmed."
      />
    </>
  );
}
