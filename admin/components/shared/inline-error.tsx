import { Reference } from "@/components/shared/page";
import { Button } from "@/components/ui/button";
import { isApiError } from "@/lib/api/errors";

/* A part of a page that couldn't be loaded, when the rest of the page still works. */
export function InlineError({ message, error, onRetry }: { message: string; error?: unknown; onRetry: () => void }) {
  const requestId = isApiError(error) ? error.requestId : undefined;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-destructive">{message}</span>
      {requestId && (
        <span className="text-muted-foreground">
          Reference <Reference>{requestId}</Reference>
        </span>
      )}
      <Button variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
