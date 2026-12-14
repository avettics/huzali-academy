"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { TextAreaField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useServerForm } from "@/hooks/use-server-form";
import { PAYMENT_ISSUE_KIND } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { PaymentIssue } from "@/lib/api/types";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const schema = z.object({
  note: z.string().trim().min(3, "Say what was done about this issue.").max(1000, "Keep it under 1,000 characters."),
});
type Values = z.input<typeof schema>;

/* Records how staff dealt with a payment issue. Changes no money. */
export function ResolveIssueDialog({
  issue,
  onOpenChange,
}: {
  issue: PaymentIssue | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { note: "" } });
  const { error, clearError, submit } = useServerForm(form, ["note"]);

  useEffect(() => {
    if (issue) {
      form.reset({ note: "" });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue?.id]);

  const resolve = useAdminMutation({
    mutationFn: (values: Values) =>
      unwrap(
        api.POST("/v1/admin/academy/payment-issues/{issueId}/resolution", {
          params: { path: { issueId: issue!.id } },
          body: { note: values.note.trim() },
        }),
      ),
    invalidates: [RESOURCES.paymentIssues],
    success: "Issue marked as resolved.",
  });

  return (
    <FormDialog
      open={issue !== null}
      onOpenChange={onOpenChange}
      title="Resolve payment issue"
      description={
        issue
          ? `${PAYMENT_ISSUE_KIND[issue.kind].label} on application ${issue.applicationReference}. Recording a resolution changes no money; refunds are handled separately.`
          : undefined
      }
      submitLabel="Mark as resolved"
      pending={resolve.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await resolve.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <TextAreaField
        control={form.control}
        name="note"
        label="What was done"
        description="For example: applicant contacted, refund requested from Paystack."
        required
        rows={4}
      />
    </FormDialog>
  );
}
