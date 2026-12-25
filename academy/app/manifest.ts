import type { MetadataRoute } from "next";

/* The installable app identity: the official Huzali Academy name and logo. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Huzali Academy",
    short_name: "Huzali Academy",
    description:
      "Huzali Academy empowers girls and young women through practical beauty education, building skills, confidence and pathways to sustainable livelihoods.",
    start_url: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#a435f0",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
