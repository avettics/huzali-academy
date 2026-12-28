import type { ReactNode } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";

/*
 * "I have read the privacy notice": the last field of every public form,
 * submitted as `privacyAcknowledged`.
 */
export function PrivacyAcknowledgement({
  id,
  noticeUrl,
  description,
  error,
}: {
  /** The checkbox's `id`, for focusing it. */
  id: string;
  noticeUrl: string;
  description?: ReactNode;
  error?: string;
}) {
  const invalid = error ? true : undefined;
  return (
    <Field orientation="horizontal" data-invalid={invalid}>
      <Checkbox
        id={id}
        name="privacyAcknowledged"
        className="bg-background"
        aria-invalid={invalid}
        aria-describedby={error ? `${id}-error` : undefined}
        // Named in the server-rendered HTML too (Base UI's checkbox is a
        // span; it links the label itself only once hydrated).
        aria-labelledby={`${id}-label`}
      />
      <FieldContent>
        <FieldLabel id={`${id}-label`} htmlFor={id} className="font-normal">
          <span>
            I have read the{" "}
            <a
              href={noticeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
            >
              privacy notice
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            .
          </span>
        </FieldLabel>
        {description ? (
          <FieldDescription>{description}</FieldDescription>
        ) : null}
        {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
      </FieldContent>
    </Field>
  );
}
