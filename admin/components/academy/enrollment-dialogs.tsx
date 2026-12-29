"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { RecordSelectField, TextAreaField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useServerForm } from "@/hooks/use-server-form";
import { useClassOptions } from "@/lib/academy/queries";
import { ENROLLMENT_STATUS, type EnrollmentStatusKey } from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { ClassOption } from "@/lib/api/types";
import { formatCalendarDate } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

/*
 * Enrolment changes. Capacity (intake, programme, class) and required fees
 * are checked by the API under lock; a refusal is shown in the dialog.
 */

const NO_CLASS = "none";

/* Every change here can move counts on the application and intake pages. */
const INVALIDATES = [RESOURCES.enrollments, RESOURCES.classOptions, RESOURCES.applications, RESOURCES.intakes];

function classLabel(option: ClassOption) {
  const places =
    option.capacity === null
      ? `${option.taken} enrolled`
      : `${option.capacity - option.taken} of ${option.capacity} places left`;
  const starts = option.startsOn ? `starts ${formatCalendarDate(option.startsOn)}, ` : "";
  return `${option.name} (${starts}${places})`;
}

function classChoices(options: ClassOption[] | undefined, currentId?: string | null) {
  return [
    { value: NO_CLASS, label: "No class yet" },
    ...(options ?? [])
      .filter((o) => o.open || o.id === currentId)
      .map((o) => ({
        value: o.id,
        label: classLabel(o),
        disabled: o.id !== currentId && o.capacity !== null && o.taken >= o.capacity,
      })),
  ];
}

function classHelp(options: { isLoading: boolean; data?: unknown; error: unknown }, help?: string) {
  if (options.isLoading) return "Loading classes…";
  return options.error && !options.data ? "The classes couldn’t be loaded. Close this and try again." : help;
}

const classSchema = z.object({ classId: z.string() });
type ClassValues = z.input<typeof classSchema>;

/* Enrols an accepted applicant, optionally straight into a class. */
export function EnrolDialog({
  open,
  onOpenChange,
  applicationId,
  offeringId,
  reference,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applicationId: string;
  offeringId: string;
  reference: string;
}) {
  const { api } = useAdminContext();
  const options = useClassOptions(open ? offeringId : null);
  const form = useForm<ClassValues>({ resolver: zodResolver(classSchema), defaultValues: { classId: NO_CLASS } });
  const { error, clearError, submit } = useServerForm(form, ["classId"]);

  useEffect(() => {
    if (open) {
      form.reset({ classId: NO_CLASS });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const enrol = useAdminMutation({
    mutationFn: (values: ClassValues) =>
      unwrap(
        api.POST("/v1/admin/academy/enrollments", {
          body: { applicationId, trainingClassId: values.classId === NO_CLASS ? null : values.classId },
        }),
      ),
    invalidates: INVALIDATES,
    success: `${reference} enrolled.`,
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Enrol student"
      description={`${reference}. Takes a place on the programme. The API checks that required fees are paid and that a place is free.`}
      submitLabel="Enrol"
      requiredNote={false}
      pending={enrol.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await enrol.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <RecordSelectField
        control={form.control}
        name="classId"
        label="Class"
        description={classHelp(options, "Optional. You can assign or change the class later.")}
        placeholder="Choose a class"
        options={classChoices(options.data)}
      />
    </FormDialog>
  );
}

/* Moves a student into another class of their programme, or out of their class. */
export function ChangeClassDialog({
  enrollment,
  onOpenChange,
}: {
  enrollment: { id: string; offeringId: string; fullName: string; trainingClass: { id: string } | null } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const options = useClassOptions(enrollment?.offeringId ?? null);
  const form = useForm<ClassValues>({ resolver: zodResolver(classSchema), defaultValues: { classId: NO_CLASS } });
  const { error, clearError, submit } = useServerForm(form, ["classId"]);

  useEffect(() => {
    if (enrollment) {
      form.reset({ classId: enrollment.trainingClass?.id ?? NO_CLASS });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrollment?.id]);

  const assign = useAdminMutation({
    mutationFn: (values: ClassValues) =>
      unwrap(
        api.PUT("/v1/admin/academy/enrollments/{enrollmentId}/class", {
          params: { path: { enrollmentId: enrollment!.id } },
          body: { trainingClassId: values.classId === NO_CLASS ? null : values.classId },
        }),
      ),
    invalidates: INVALIDATES,
    success: "Class updated.",
  });

  return (
    <FormDialog
      open={enrollment !== null}
      onOpenChange={onOpenChange}
      title="Change class"
      description={enrollment ? `${enrollment.fullName}. Only classes of their programme are offered.` : undefined}
      submitLabel="Save class"
      requiredNote={false}
      pending={assign.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await assign.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <RecordSelectField
        control={form.control}
        name="classId"
        label="Class"
        description={classHelp(options)}
        placeholder="Choose a class"
        options={classChoices(options.data, enrollment?.trainingClass?.id)}
      />
    </FormDialog>
  );
}

/* What each status change is called, and what it means. */
export const ENROLLMENT_ACTION: Record<
  EnrollmentStatusKey,
  { label: string; description: string; destructive?: boolean }
> = {
  active: { label: "Make active", description: "The student takes (or takes back) their place." },
  deferred: {
    label: "Defer",
    description: "The student pauses and gives up their place until made active again, if a place is free then.",
  },
  completed: { label: "Mark as completed", description: "The student finished the programme. This is final." },
  withdrawn: {
    label: "Withdraw",
    description: "The student leaves the programme and their place is freed. This is final.",
    destructive: true,
  },
  pending: { label: "Mark as pending", description: "" },
};

const statusSchema = z.object({ reason: z.string().trim().max(2000, "Keep it under 2,000 characters.") });
type StatusValues = z.input<typeof statusSchema>;

export function EnrollmentStatusDialog({
  change,
  onOpenChange,
}: {
  change: { enrollmentId: string; fullName: string; to: EnrollmentStatusKey } | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const form = useForm<StatusValues>({ resolver: zodResolver(statusSchema), defaultValues: { reason: "" } });
  const { error, clearError, submit } = useServerForm(form, ["reason"]);

  useEffect(() => {
    if (change) {
      form.reset({ reason: "" });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [change?.enrollmentId, change?.to]);

  const update = useAdminMutation({
    mutationFn: (values: StatusValues) =>
      unwrap(
        api.POST("/v1/admin/academy/enrollments/{enrollmentId}/status", {
          params: { path: { enrollmentId: change!.enrollmentId } },
          body: { status: change!.to, reason: values.reason.trim() || null },
        }),
      ),
    invalidates: INVALIDATES,
    success: () => `${change!.fullName}: ${ENROLLMENT_STATUS[change!.to].label.toLowerCase()}.`,
  });

  const action = change ? ENROLLMENT_ACTION[change.to] : null;
  return (
    <FormDialog
      open={change !== null}
      onOpenChange={onOpenChange}
      title={action?.label ?? ""}
      description={change && action ? `${change.fullName}. ${action.description}` : undefined}
      submitLabel={action?.label ?? ""}
      requiredNote={false}
      pending={update.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await update.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <TextAreaField
        control={form.control}
        name="reason"
        label="Internal note"
        description="Optional. Kept in the audit log. Don’t include sensitive personal details."
        rows={3}
      />
    </FormDialog>
  );
}
