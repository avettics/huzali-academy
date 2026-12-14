import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import type { Metadata } from "next";
import { Manrope, Playfair_Display } from "next/font/google";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { serverClerkConfigState } from "@/lib/auth/clerk-config";
import { siteUrl } from "@/lib/config";
import { cn } from "@/lib/utils";
import { ThemeProvider } from "@/providers/theme-provider";

import "./globals.css";

const manrope = Manrope({ subsets: ["latin"], variable: "--font-manrope" });
const playfair = Playfair_Display({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-playfair" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "Huzali Admin", template: "%s · Huzali Admin" },
  description: "Huzali administration.",
  robots: { index: false, follow: false, nocache: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const app = (
    <ThemeProvider>
      <TooltipProvider>
        {children}
        <Toaster position="top-right" />
      </TooltipProvider>
    </ThemeProvider>
  );
  return (
    <html
      lang="en-KE"
      suppressHydrationWarning
      className={cn("font-sans antialiased", manrope.variable, playfair.variable)}
    >
      <body className="min-h-svh bg-background text-foreground">
        {/* Without valid keys Clerk is not mounted at all; protected routes then show "sign-in is not configured". */}
        {serverClerkConfigState().ok ? (
          <ClerkProvider appearance={{ theme: shadcn }} afterSignOutUrl="/sign-in">
            {app}
          </ClerkProvider>
        ) : (
          app
        )}
      </body>
    </html>
  );
}
