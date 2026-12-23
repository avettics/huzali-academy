import { Wordmark } from "@/components/brand/wordmark";
import { Container } from "@/components/layout/container";
import { DesktopNavigation } from "@/components/layout/desktop-navigation";
import { MobileNavigation } from "@/components/layout/mobile-navigation";
import { supportAvailable } from "@/lib/support";

export async function SiteHeader() {
  // Cached for about a minute, so the header stays prerendered.
  const support = await supportAvailable();

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur-md">
      {/*
       * Desktop: three-column grid (1fr / auto / 1fr) keeps the navigation
       * mathematically centred regardless of wordmark and CTA widths.
       */}
      <Container className="flex h-16 items-center gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Wordmark className="shrink-0 justify-self-start" />

        <DesktopNavigation support={support} />
        <MobileNavigation support={support} />
      </Container>
    </header>
  );
}
