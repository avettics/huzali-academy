import { CloudOffIcon, InboxIcon, LockIcon, TriangleAlertIcon, type LucideIcon } from "lucide-react";

import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { isApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

import { Reference } from "./page";

type StateProps = {
  title?: string;
  /* 1 when the state is the whole page (access screens); 2 inside a page. */
  headingLevel?: 1 | 2 | 3;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
};

function State({
  icon: Icon,
  title,
  description,
  action,
  className,
  headingLevel = 2,
  tone = "muted",
}: StateProps & { icon: LucideIcon; title: string; tone?: "muted" | "destructive" }) {
  return (
    <Empty className={cn("border border-dashed", className)}>
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className={tone === "destructive" ? "bg-destructive/10 text-destructive" : undefined}
        >
          <Icon />
        </EmptyMedia>
        <EmptyTitle role="heading" aria-level={headingLevel}>
          {title}
        </EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}

/* Nothing to show yet: say what will appear here, never placeholder figures. */
export function EmptyState({ title = "Nothing here yet", ...props }: StateProps & { icon?: LucideIcon }) {
  return <State icon={props.icon ?? InboxIcon} title={title} {...props} />;
}

/*
 * Something failed to load. Pass the query's `error` to show the API's own
 * message and request reference; explicit `description`/`requestId` win.
 */
export function ErrorState({
  title = "This couldn’t be loaded",
  error,
  description = isApiError(error) ? error.message : "Something went wrong while loading this information. Try again.",
  requestId = isApiError(error) ? error.requestId : undefined,
  ...props
}: StateProps & { requestId?: string; error?: unknown }) {
  return (
    <State
      icon={TriangleAlertIcon}
      tone="destructive"
      title={title}
      description={
        <>
          {description}
          {requestId && (
            <span className="mt-2 block">
              Reference <Reference>{requestId}</Reference>
            </span>
          )}
        </>
      }
      {...props}
    />
  );
}

/* Signed in, but this administrator may not use this (or is suspended). Deliberately unspecific. */
export function AccessDeniedState({
  title = "You don’t have access",
  description = "Your account doesn’t have permission to use this. If you think it should, ask a Huzali administrator to review your access.",
  ...props
}: StateProps) {
  return <State icon={LockIcon} title={title} description={description} {...props} />;
}

export function ServiceUnavailableState({
  title = "Service unavailable",
  description = "The Huzali service can’t be reached right now. Try again in a few minutes.",
  requestId,
  ...props
}: StateProps & { requestId?: string }) {
  return (
    <State
      icon={CloudOffIcon}
      title={title}
      description={
        <>
          {description}
          {requestId && (
            <span className="mt-2 block">
              Reference <Reference>{requestId}</Reference>
            </span>
          )}
        </>
      }
      {...props}
    />
  );
}

export function LoadingState({
  rows = 3,
  className,
  label = "Loading",
}: {
  rows?: number;
  className?: string;
  label?: string;
}) {
  return (
    <div role="status" aria-label={label} className={cn("flex flex-col gap-3", className)}>
      <Skeleton className="h-8 w-48" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full" />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}
