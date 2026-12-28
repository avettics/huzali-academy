import type { MetadataRoute } from "next";

import { onlineFeaturesEnabled } from "@/lib/api/client";
import { courses } from "@/lib/courses";
import { siteUrl } from "@/lib/site";

/*
 * The public pages worth finding in a search. Left out: Gallery and Our
 * Awards until they have content, and Apply, which Admissions leads to.
 * Add a page here when it is published.
 */
const paths = [
  "",
  "/academy",
  "/academy/our-story",
  "/academy/our-team",
  "/courses",
  ...courses.map((course) => course.href ?? `/courses/${course.slug}`),
  "/admissions",
  "/partnerships",
  "/partnerships/become-a-partner",
  "/support",
  "/contact",
  // Published only with the online features, like the page itself.
  ...(onlineFeaturesEnabled ? ["/privacy-notice"] : []),
];

export default function sitemap(): MetadataRoute.Sitemap {
  return paths.map((path) => ({ url: `${siteUrl}${path}` }));
}
