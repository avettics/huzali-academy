import type { Metadata } from "next";
import { Manrope, Playfair_Display } from "next/font/google";

import { ThemeProvider } from "@/components/theme/theme-provider";
import { siteDescription, siteName, siteUrl } from "@/lib/site";
import { cn } from "@/lib/utils";

import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
});

const playfairDisplay = Playfair_Display({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-playfair",
});

/*
 * Site-wide identity. The icons, web manifest and social sharing image come
 * from files in this folder (icon.png, apple-icon.png, favicon.ico,
 * manifest.ts, opengraph-image.jpg), all made from the official logo. Shared
 * links take their title and description from the page itself.
 */
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: siteName,
  title: {
    default: siteName,
    template: `%s | ${siteName}`,
  },
  description: siteDescription,
  openGraph: { type: "website", siteName, locale: "en_KE" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // next-themes adds the theme class to <html> before hydration.
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "h-full antialiased",
        manrope.variable,
        playfairDisplay.variable,
      )}
    >
      <body className="flex min-h-full flex-col">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
