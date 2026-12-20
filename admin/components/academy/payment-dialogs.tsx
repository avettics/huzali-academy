"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { RecordSelectField, TextAreaField, TextField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useServerForm } from "@/hooks/use-server-form";
import { FEE_KIND } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { ApplicationDetail, ApplicationPayment } from "@/lib/api/types";
import { formatMinorUnits } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const reason = (message: string) => z.string().trim().min(3, message).max(1000, "Keep it under 1,000 characters.");

const reopenSchema = z.object({ reason: reason("Say why payment is being reopened.") });
type ReopenValues = z.input<typeof reopenSchema>;

/*
 * Reopens payment for an application whose refund was referred to
 * admissions: the applicant may pay the registration fee again in a new
 * payment window. Changes no application or enrolment status.
 */
export function ReopenPaymentDialog({
  applicationId,
  open,
  onOpenChange,
}: {
  applicationId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const form = useForm<ReopenValues>({ resolver: zodResolver(reopenSchema), defaultValues: { reason: "" } });
  const { error, clearError, submit } = useServerForm(form, ["reason"]);

  useEffect(() => {
    if (open) {
      form.reset({ reason: "" });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const reopen = useAdminMutation({
    mutationFn: (values: ReopenValues) =>
      unwrap(
        api.POST("/v1/admin/academy/applications/{applicationId}/payment/reopen", {
          params: { path: { applicationId } },
          body: { reason: values.reason.trim() },
        }),
      ),
    invalidates: [RESOURCES.paymentRefunds, RESOURCES.applications],
    success: "Payment reopened. The applicant can pay in a new payment window.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Reopen payment"
      description="The applicant will be able to pay the registration fee they still owe, in a new payment window starting now. The application’s status doesn’t change."
      submitLabel="Reopen payment"
      pending={reopen.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await reopen.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <TextAreaField
        control={form.control}
        name="reason"
        label="Reason"
        description="Kept in the audit log. For example: admissions agreed the applicant may continue."
        required
        rows={3}
      />
    </FormDialog>
  );
}

type Fee = ApplicationDetail["balance"]["obligations"][number];

const allocateSchema = z.object({
  obligationId: z.string().min(1, "Choose the fee."),
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,3}(,?\d{3})*(\.\d{1,2})?$/, "Enter an amount such as 4,999 or 4999.50."),
  reason: reason("Say why this money is being allocated."),
});
type AllocateValues = z.input<typeof allocateSchema>;

/* Major units as typed in the amount field, e.g. 4,999.50 (no currency). */
const majorUnits = (minor: number) =>
  (minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/*
 * Allocates a confirmed payment's unallocated money to an outstanding fee
 * of the same application. The server checks what is available and owed,
 * and a request key per opening makes a retried submission harmless.
 */
export function AllocatePaymentDialog({
  payment,
  fees,
  onOpenChange,
}: {
  payment: ApplicationPayment | null;
  fees: Fee[];
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  // One per opening of the dialog: a resubmission after a lost response is a retry.
  const requestKey = useRef("");
  const form = useForm<AllocateValues>({
    resolver: zodResolver(allocateSchema),
    defaultValues: { obligationId: "", amount: "", reason: "" },
  });
  const { error, clearError, submit } = useServerForm(form, ["obligationId", "amount", "reason"]);
  const outstanding = useMemo(
    () =>
      payment
        ? fees.filter(
            (fee) => fee.status === "outstanding" && fee.currency === payment.currency && fee.outstandingMinor > 0,
          )
        : [],
    [fees, payment],
  );
  const chosen = useWatch({ control: form.control, name: "obligationId" });

  useEffect(() => {
    if (payment) {
      const only = outstanding.length === 1 ? outstanding[0] : null;
      form.reset({
        obligationId: only?.id ?? "",
        amount: only ? majorUnits(Math.min(payment.unallocatedMinor, only.outstandingMinor)) : "",
        reason: "",
      });
      requestKey.current = crypto.randomUUID();
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment?.id]);

  // Choosing a fee fills in the most that can go to it.
  useEffect(() => {
    const fee = outstanding.find((f) => f.id === chosen);
    if (payment && fee) {
      form.setValue("amount", majorUnits(Math.min(payment.unallocatedMinor, fee.outstandingMinor)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen]);

  const allocate = useAdminMutation({
    mutationFn: (values: AllocateValues) =>
      unwrap(
        api.POST("/v1/admin/academy/payments/{paymentId}/allocations", {
          params: { path: { paymentId: payment!.id } },
          body: {
            obligationId: values.obligationId,
            amount: values.amount.trim(),
            reason: values.reason.trim(),
            requestKey: requestKey.current,
          },
        }),
      ),
    invalidates: [RESOURCES.paymentRefunds, RESOURCES.applications, RESOURCES.paymentIssues],
    success: (result) => (result.replayed ? "This allocation was already recorded." : "Payment allocated to the fee."),
  });

  return (
    <FormDialog
      open={payment !== null}
      onOpenChange={onOpenChange}
      title="Allocate unallocated money"
      description={
        payment
          ? `${formatMinorUnits(payment.unallocatedMinor, payment.currency)} of this payment isn’t used by any fee. Allocate it to a fee this application still owes. The original payment records are kept.`
          : undefined
      }
      submitLabel="Allocate"
      pending={allocate.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await allocate.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <RecordSelectField
        control={form.control}
        name="obligationId"
        label="Fee"
        required
        placeholder={outstanding.length ? "Choose a fee" : "No fee is owed"}
        options={outstanding.map((fee) => ({
          value: fee.id,
          label: `${FEE_KIND[fee.kind]}: ${formatMinorUnits(fee.outstandingMinor, fee.currency)} owed`,
        }))}
      />
      <TextField
        control={form.control}
        name="amount"
        label={`Amount (${payment?.currency ?? ""})`}
        description="At most what the payment has unallocated and what the fee still owes."
        required
        inputProps={{ inputMode: "decimal", autoComplete: "off", className: "tabular-nums" }}
      />
      <TextAreaField
        control={form.control}
        name="reason"
        label="Reason"
        description="Kept with the allocation and in the audit log. For example: duplicate payment applied to tuition at the applicant’s request."
        required
        rows={3}
      />
    </FormDialog>
  );
}
