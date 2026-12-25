import { BrandLockup } from "@/components/brand/brand-logo";
import { Container } from "@/components/layout/container";
import { DesktopNavigation } from "@/components/layout/desktop-navigation";
import { MobileNavigation } from "@/components/layout/mobile-navigation";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur-md">
      {/*
       * From 1440px (the container's maximum width): a three-column grid
       * (1fr / auto / 1fr) keeps the navigation mathematically centred
       * regardless of logo and action widths. Below that, both actions
       * (Support the Academy + Apply Now) don't fit in an equal side column,
       * so the navigation centres in the space left.
       */}
      <Container className="flex h-16 items-center gap-4 xl:gap-6 min-[90rem]:grid min-[90rem]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <BrandLockup className="shrink-0 justify-self-start" />
        <DesktopNavigation />
        <MobileNavigation />
      </Container>
    </header>
  );
}
