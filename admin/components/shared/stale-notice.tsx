"use client";

import { TriangleAlertIcon } from "lucide-react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/*
 * Shown above information that is still on screen after its latest refresh
 * failed: it stays readable, but may be out of date. Renders nothing while
 * the information is current.
 */
export function StaleNotice({
  query,
}: {
  query: { data: unknown; error: unknown; isFetching: boolean; refetch: () => unknown };
}) {
  if (!query.error || query.data === undefined) return null;
  return (
    <Alert role="status" className="has-data-[slot=alert-action]:pr-28">
      <TriangleAlertIcon />
      <AlertTitle>This may be out of date</AlertTitle>
      <AlertDescription>The latest refresh didn’t work, so this shows what was loaded before.</AlertDescription>
      <AlertAction>
        <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => query.refetch()}>
          Refresh
        </Button>
      </AlertAction>
    </Alert>
  );
}
