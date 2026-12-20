"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { TextAreaField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useServerForm } from "@/hooks/use-server-form";
import { PAYMENT_ISSUE_KIND, RESOLUTION_OUTCOME } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { PaymentIssue, PaymentIssueOutcome } from "@/lib/api/types";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const schema = z.object({
  outcome: z.string().min(1, "Choose what was decided."),
  note: z.string().trim().min(3, "Say what was done about this issue.").max(1000, "Keep it under 1,000 characters."),
});
type Values = z.input<typeof schema>;

/*
 * Records how staff dealt with a payment issue: an outcome the server checks
 * against the records, and a note. Changes no money, application or
 * enrolment; for a refund the outcome decides whether the applicant may pay
 * again.
 */
export function ResolveIssueDialog({
  issue,
  onOpenChange,
}: {
  issue: PaymentIssue | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { outcome: "", note: "" } });
  const { error, clearError, submit } = useServerForm(form, ["outcome", "note"]);
  const outcomes = issue?.outcomes ?? [];

  useEffect(() => {
    if (issue) {
      // A single possible outcome is preselected; a choice that matters is never.
      form.reset({ outcome: issue.outcomes.length === 1 ? issue.outcomes[0] : "", note: "" });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue?.id]);

  const resolve = useAdminMutation({
    mutationFn: (values: Values) =>
      unwrap(
        api.POST("/v1/admin/academy/payment-issues/{issueId}/resolution", {
          params: { path: { issueId: issue!.id } },
          body: { outcome: values.outcome as PaymentIssueOutcome, note: values.note.trim() },
        }),
      ),
    invalidates: [RESOURCES.paymentIssues, RESOURCES.paymentRefunds, RESOURCES.applications],
    success: "Issue resolved.",
  });

  return (
    <FormDialog
      open={issue !== null}
      onOpenChange={onOpenChange}
      title="Resolve payment issue"
      description={
        issue
          ? `${PAYMENT_ISSUE_KIND[issue.kind].label} on application ${issue.applicationReference}. Resolving changes no money and never changes the application or an enrolment.`
          : undefined
      }
      submitLabel="Resolve"
      pending={resolve.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await resolve.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      {outcomes.length > 1 && (
        <Controller
          control={form.control}
          name="outcome"
          render={({ field, fieldState }) => (
            <FieldSet data-invalid={fieldState.invalid || undefined}>
              <FieldLegend variant="label">
                Decision{" "}
                <span aria-hidden className="text-destructive">
                  *
                </span>
              </FieldLegend>
              <FieldDescription>Checked against the records and kept in the audit log.</FieldDescription>
              <RadioGroup value={field.value} onValueChange={(value) => field.onChange(value)}>
                {outcomes.map((outcome) => (
                  <Field key={outcome} orientation="horizontal">
                    <RadioGroupItem value={outcome} id={`outcome-${outcome}`} aria-invalid={fieldState.invalid} />
                    <FieldContent>
                      <FieldLabel htmlFor={`outcome-${outcome}`}>{RESOLUTION_OUTCOME[outcome].label}</FieldLabel>
                      <FieldDescription>{RESOLUTION_OUTCOME[outcome].description}</FieldDescription>
                    </FieldContent>
                  </Field>
                ))}
              </RadioGroup>
              {fieldState.error && <FieldError>{fieldState.error.message}</FieldError>}
            </FieldSet>
          )}
        />
      )}
      <TextAreaField
        control={form.control}
        name="note"
        label="What was done"
        description="For example: applicant contacted; refund confirmed in Paystack. Don’t include card or bank details."
        required
        rows={4}
      />
    </FormDialog>
  );
}
