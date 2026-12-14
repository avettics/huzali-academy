import { CircleAlertIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Reference } from "@/components/shared/page";

/* Form-level error (not tied to one field), e.g. a conflict or an unavailable service. */
export function FormError({
  title = "This couldn’t be saved",
  message,
  requestId,
}: {
  title?: string;
  message?: string | null;
  requestId?: string;
}) {
  if (!message) return null;
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {message}
        {requestId && (
          <span className="mt-1 block">
            Reference <Reference>{requestId}</Reference>
          </span>
        )}
      </AlertDescription>
    </Alert>
  );
}
