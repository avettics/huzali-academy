"use client";

import { useRef, useState } from "react";
import type { FieldPath, FieldValues, UseFormReturn } from "react-hook-form";

import { applyApiErrors } from "@/components/forms/api-errors";

type FormProblem = { message: string; requestId?: string } | null;

/*
 * Submits a react-hook-form through an API call. The API's field messages
 * land on the matching fields; anything else becomes the form-level error.
 * `submit(action)` returns an onSubmit handler; the action runs only with
 * values that passed the form's own validation, and never twice at once:
 * handleSubmit doesn't block a second submission while the first is pending.
 */
export function useServerForm<TValues extends FieldValues>(
  form: UseFormReturn<TValues>,
  fields: readonly FieldPath<TValues>[],
) {
  const [error, setError] = useState<FormProblem>(null);
  const running = useRef(false);
  const submit = (action: (values: TValues) => Promise<unknown>) =>
    form.handleSubmit(async (values) => {
      if (running.current) return;
      running.current = true;
      setError(null);
      try {
        await action(values);
      } catch (cause) {
        setError(applyApiErrors(cause, form.setError, fields));
      } finally {
        running.current = false;
      }
    });
  return { error, clearError: () => setError(null), submit };
}
