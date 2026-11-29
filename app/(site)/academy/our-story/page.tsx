import type { Metadata } from "next";

import { OurStory } from "@/components/academy/our-story";
import { PageHeader } from "@/components/layout/page-header";

/*
 * Our Story: the founding story, on its own page.
 */

export const metadata: Metadata = {
  title: "Our Story",
  description:
    "How Huzali Beauty Academy began: the founders and journey behind the Academy.",
};

export default function OurStoryPage() {
  return (
    <>
      <PageHeader
        title="Born from resilience. Built to empower."
        description="The courage and friendship behind Huzali Beauty Academy."
      />

      <OurStory />
    </>
  );
}
