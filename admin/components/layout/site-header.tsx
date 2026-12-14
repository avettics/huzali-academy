import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

import { AppBreadcrumbs } from "./breadcrumbs";
import { ThemeToggle } from "./theme-toggle";

/* sidebar-07's header (trigger, separator, breadcrumbs), made sticky, with notifications and the theme control on the right. */
export function SiteHeader({ actions }: { actions?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background transition-[width,height] ease-linear">
      <div className="flex min-w-0 flex-1 items-center gap-2 px-4">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-auto" />
        <AppBreadcrumbs />
      </div>
      <div className="flex items-center gap-1 px-4">
        {actions}
        <ThemeToggle />
      </div>
    </header>
  );
}
