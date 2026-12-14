import type { Metadata } from "next";

import {
  TeamInstructorsAndTrainers,
  TeamLeadership,
} from "@/components/academy/team-sections";
import { PageHeader } from "@/components/layout/page-header";

/*
 * Our Team: Huzali Beauty Academy personnel only. The Page Header, then the
 * leadership team and instructors & trainers (see
 * components/academy/team-sections.tsx; unconfirmed profiles are labelled
 * as placeholders).
 */

const description =
  "Meet the people whose passion, experience and dedication help make learning possible at Huzali Beauty Academy.";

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

      <TeamLeadership />
      <TeamInstructorsAndTrainers />
    </>
  );
}
