"use client";

import type { UseQueryResult } from "@tanstack/react-query";

import { Page } from "@/components/shared/page";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { isApiError } from "@/lib/api/errors";

/*
 * What a detail page shows until its record has loaded: a skeleton, "not
 * found" for a wrong link, or an error with the request reference and a
 * retry. Use as `if (!query.data) return <DetailFallback … />`.
 */
export function DetailFallback({
  query,
  notFoundTitle,
  notFoundDescription = "It may have been removed, or the link is wrong.",
}: {
  query: Pick<UseQueryResult<unknown>, "error" | "refetch">;
  notFoundTitle: string;
  notFoundDescription?: string;
}) {
  const { error } = query;
  if (!error) {
    return (
      <Page>
        <LoadingState />
      </Page>
    );
  }
  const notFound = isApiError(error) && error.code === "not_found";
  return (
    <Page>
      <ErrorState
        headingLevel={1}
        {...(notFound
          ? {
              title: notFoundTitle,
              description: notFoundDescription,
              requestId: isApiError(error) ? error.requestId : undefined,
            }
          : { error })}
        action={
          notFound ? undefined : (
            <Button variant="outline" onClick={() => query.refetch()}>
              Try again
            </Button>
          )
        }
      />
    </Page>
  );
}
