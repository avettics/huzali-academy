"use client";

import { useEffect } from "react";

import { Page } from "@/components/shared/page";
import { ErrorState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";

/*
 * A page that crashed while rendering. The sidebar and header keep working,
 * so the administrator can move on or try again. The message is ours: a
 * thrown value may contain details that don't belong on screen.
 */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String(error.digest) : undefined;
  return (
    <Page>
      <ErrorState
        headingLevel={1}
        title="This page stopped working"
        description="Something went wrong while showing this page. Nothing you had already saved is lost."
        requestId={digest}
        action={<Button onClick={() => retry()}>Try again</Button>}
      />
    </Page>
  );
}
