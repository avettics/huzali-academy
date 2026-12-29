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
import { APPLICATION_STATUS } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { ApplicationDecision, ApplicationDetail } from "@/lib/api/types";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

/* What each decision is called, and what it does (as the API does it). */
export const DECISION_COPY: Record<
  ApplicationDecision,
  { label: string; title: string; description: string; submit: string; destructive?: boolean; done: string }
> = {
  start_review: {
    label: "Start review",
    title: "Start review",
    description: "Marks the application as under review. Nothing changes for the applicant.",
    submit: "Start review",
    done: "Review started.",
  },
  waitlist: {
    label: "Waitlist",
    title: "Waitlist application",
    description: "Keeps the application open without a place. You can accept or reject it later.",
    submit: "Waitlist",
    done: "Application waitlisted.",
  },
  accept: {
    label: "Accept",
    title: "Accept application",
    description:
      "The applicant becomes a person on record and can be enrolled once the required fees are paid. Tuition is charged if that is configured.",
    submit: "Accept",
    done: "Application accepted.",
  },
  reject: {
    label: "Reject",
    title: "Reject application",
    description:
      "Closes the application for good. Unpaid fees are cancelled; money already paid stays on record for a refund decision.",
    submit: "Reject",
    destructive: true,
    done: "Application rejected.",
  },
  withdraw: {
    label: "Withdraw",
    title: "Withdraw application",
    description:
      "Use when the applicant asks to withdraw. Closes the application for good, frees any place, and cancels unpaid fees.",
    submit: "Withdraw",
    destructive: true,
    done: "Application withdrawn.",
  },
};

const schema = z.object({
  reason: z.string().trim().max(2000, "Keep it under 2,000 characters."),
  person: z.enum(["existing", "new"]).optional(),
});
type Values = z.input<typeof schema>;

export function ApplicationDecisionDialog({
  detail,
  decision,
  onOpenChange,
}: {
  detail: ApplicationDetail;
  decision: ApplicationDecision | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const { application, personMatch } = detail;
  const needsPerson = decision === "accept" && personMatch !== null;
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { reason: "" } });
  const { error, clearError, submit } = useServerForm(form, ["reason"]);

  useEffect(() => {
    if (decision) {
      form.reset({ reason: "", person: undefined });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decision]);

  const decide = useAdminMutation({
    mutationFn: (values: Values & { decision: ApplicationDecision }) =>
      unwrap(
        api.POST("/v1/admin/academy/applications/{applicationId}/decisions", {
          params: { path: { applicationId: application.id } },
          body: {
            decision: values.decision,
            reason: values.reason.trim() || null,
            ...(values.decision === "accept" && values.person ? { person: values.person } : {}),
          },
        }),
      ),
    invalidates: [
      RESOURCES.applications,
      RESOURCES.paymentAttempts,
      RESOURCES.paymentRefunds,
      // Accepting, rejecting and withdrawing take or free places.
      RESOURCES.intakes,
    ],
    success: (result) => `${application.reference}: ${APPLICATION_STATUS[result.status].label.toLowerCase()}.`,
  });

  const copy = decision ? DECISION_COPY[decision] : null;
  return (
    <FormDialog
      open={decision !== null}
      onOpenChange={onOpenChange}
      title={copy?.title ?? ""}
      description={copy ? `${application.reference}. ${copy.description}` : undefined}
      submitLabel={copy?.submit ?? ""}
      requiredNote={needsPerson}
      pending={decide.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        if (needsPerson && !values.person) {
          form.setError("person", { message: "Choose whether this is the same person." });
          return;
        }
        await decide.mutateAsync({ ...values, decision: decision! });
        onOpenChange(false);
      })}
    >
      {needsPerson && (
        <Controller
          control={form.control}
          name="person"
          render={({ field, fieldState }) => (
            <FieldSet data-invalid={fieldState.invalid || undefined}>
              <FieldLegend variant="label">
                Someone with this email is already on record: {personMatch.fullName}{" "}
                <span aria-hidden className="text-destructive">
                  *
                </span>
              </FieldLegend>
              <FieldDescription>Records are never merged automatically. Your choice is audited.</FieldDescription>
              <RadioGroup value={field.value ?? ""} onValueChange={(value) => field.onChange(value)}>
                <Field orientation="horizontal">
                  <RadioGroupItem value="existing" id="person-existing" aria-invalid={fieldState.invalid} />
                  <FieldContent>
                    <FieldLabel htmlFor="person-existing">Same person</FieldLabel>
                    <FieldDescription>Link this application to {personMatch.fullName}.</FieldDescription>
                  </FieldContent>
                </Field>
                <Field orientation="horizontal">
                  <RadioGroupItem value="new" id="person-new" aria-invalid={fieldState.invalid} />
                  <FieldContent>
                    <FieldLabel htmlFor="person-new">Different person</FieldLabel>
                    <FieldDescription>
                      Create a separate record, for example a relative sharing an email.
                    </FieldDescription>
                  </FieldContent>
                </Field>
              </RadioGroup>
              {fieldState.error && <FieldError>{fieldState.error.message}</FieldError>}
            </FieldSet>
          )}
        />
      )}
      <TextAreaField
        control={form.control}
        name="reason"
        label="Internal note"
        description="Optional. Kept in the audit log; never shown to the applicant. Don’t include sensitive personal details."
        rows={3}
      />
    </FormDialog>
  );
}
