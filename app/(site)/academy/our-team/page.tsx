import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  TeamInstructorsAndTrainers,
  TeamLeadership,
} from "@/components/academy/team-sections";
import { PageHeader } from "@/components/layout/page-header";
import { teamPublished } from "@/lib/publication";

/*
 * Our Team: Huzali Beauty Academy personnel only. The Page Header, then the
 * leadership team and instructors & trainers (see
 * components/academy/team-sections.tsx; unconfirmed profiles show only in
 * development, labelled as placeholders). Published under
 * `teamApprovedForPublication` (lib/publication.ts).
 */

const description =
  "Meet the people whose passion, experience and dedication help make learning possible at Huzali Beauty Academy.";

export const metadata: Metadata = {
  title: "Our Team",
  description,
};

export default function OurTeamPage() {
  if (!teamPublished) {
    notFound();
  }

  return (
    <>
      <PageHeader
        eyebrow="Our Team"
        title="The people behind the purpose."
        description={description}
      />

      <TeamLeadership />
      <TeamInstructorsAndTrainers />
    </>
  );
}
