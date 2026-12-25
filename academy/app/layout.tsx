import type { Metadata, Viewport } from "next";
import { Manrope, Playfair_Display } from "next/font/google";

import { ThemeProvider } from "@/components/theme/theme-provider";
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

const description =
  "Huzali Academy empowers girls and young women through practical beauty education, building skills, confidence and pathways to sustainable livelihoods.";

/*
 * Site-wide identity. The icons, web manifest and social sharing image come
 * from files in this folder (icon.png, apple-icon.png, favicon.ico,
 * manifest.ts, opengraph-image.jpg), all made from the official logo.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://huzali.academy"),
  applicationName: "Huzali Academy",
  title: {
    default: "Huzali Academy",
    template: "%s | Huzali Academy",
  },
  description,
  openGraph: {
    type: "website",
    siteName: "Huzali Academy",
    locale: "en_KE",
    title: "Huzali Academy",
    description,
  },
  twitter: { card: "summary_large_image" },
};

/* Browser chrome follows the visitor's theme. */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#141216" },
  ],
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
