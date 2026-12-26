import { ClosingCtaGate } from "@/components/layout/closing-cta-gate";
import { SharedSupportApplyCta } from "@/components/layout/shared-support-apply-cta";
import { SiteShell } from "@/components/layout/site-shell";

export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    // The shared closing invitation, except on the pages ClosingCtaGate lists.
    <SiteShell
      beforeFooter={
        <ClosingCtaGate>
          <SharedSupportApplyCta />
        </ClosingCtaGate>
      }
    >
      {children}
    </SiteShell>
  );
}
