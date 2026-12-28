import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

/*
 * Everything may be crawled. Private pages (an applicant's application) say
 * `noindex` themselves: blocking them here would stop crawlers seeing that.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
