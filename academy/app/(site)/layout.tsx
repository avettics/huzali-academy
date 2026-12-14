import { SharedSupportApplyCta } from "@/components/layout/shared-support-apply-cta";
import { SiteShell } from "@/components/layout/site-shell";

export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    // The shared closing invitation appears on every public page.
    <SiteShell beforeFooter={<SharedSupportApplyCta />}>{children}</SiteShell>
  );
}
