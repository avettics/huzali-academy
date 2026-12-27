import type { Metadata } from "next";

import { TeamMembers } from "@/components/academy/team-sections";
import { PageHeader } from "@/components/layout/page-header";

/*
 * Our Team: Huzali Academy personnel only. The Page Header, then one
 * team grid (see components/academy/team-sections.tsx).
 */

const description =
  "Meet the people whose passion, experience and dedication help make learning possible at Huzali Academy.";

export const metadata: Metadata = {
  title: "Our Team",
  description,
};

export default function OurTeamPage() {
  return (
    <>
      <PageHeader
        title="The people behind the purpose."
        description="Meet the people who make learning possible at Huzali."
      />

      <TeamMembers />
    </>
  );
}
