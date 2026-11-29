import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  /*
   * Admissions is the one informational destination while online
   * applications do not exist. Temporary (307), so `/apply` can become the
   * application itself later.
   */
  async redirects() {
    return [
      { source: "/apply", destination: "/admissions", permanent: false },
      // The Student Life page was removed; the Gallery covers it.
      { source: "/student-life", destination: "/gallery", permanent: true },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
