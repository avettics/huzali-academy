import type { Metadata } from "next";

import { ComingSoon } from "@/components/layout/coming-soon";
import { PageHeader } from "@/components/layout/page-header";

/*
 * Gallery: awaiting content. The page header, then the shared coming-soon
 * notice (as on Our Awards) until the gallery is published.
 */

const description =
  "A look at practical training and student life at Huzali Academy.";

export const metadata: Metadata = {
  title: "Gallery",
  description,
};

export default function GalleryPage() {
  return (
    <>
      <PageHeader
        title="Moments that tell our story."
        description="Moments from training and student life."
      />

      <ComingSoon
        id="gallery-coming-soon-title"
        title="Gallery coming soon"
        description="Photos and highlights from our training programmes, events and Academy experiences will be shared here soon."
      />
    </>
  );
}
