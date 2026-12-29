import Link from "next/link";

import { AccessScreen } from "@/components/layout/access-screen";
import { EmptyState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <AccessScreen>
      <EmptyState
        className="border-0"
        headingLevel={1}
        title="Page not found"
        description="This page doesn’t exist, or isn’t available yet."
        action={
          <Button nativeButton={false} render={<Link href="/" prefetch={false} />}>
            Go to the dashboard
          </Button>
        }
      />
    </AccessScreen>
  );
}
