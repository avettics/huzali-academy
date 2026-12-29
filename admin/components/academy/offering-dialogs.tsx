"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { RecordSelectField, TextAreaField, TextField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useCan } from "@/components/shared/require-permission";
import { useServerForm } from "@/hooks/use-server-form";
import {
  blankToNull,
  capacityValue,
  optionalCapacity,
  optionalDate,
  optionalText,
  requiredName,
} from "@/lib/academy/form-schemas";
import { useProgrammes } from "@/lib/academy/queries";
import { unwrap } from "@/lib/api/client";
import type { IntakeDetail, Offering, TrainingClass } from "@/lib/api/types";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const CAPACITY_HELP = "Most students in this programme for this intake. Leave empty for no programme limit.";

const offerSchema = z.object({ programmeId: z.string().min(1, "Choose a programme."), capacity: optionalCapacity });
type OfferValues = z.input<typeof offerSchema>;

/* Offers a programme in an intake (applications for it open once the intake is published). */
export function OfferProgrammeDialog({
  open,
  onOpenChange,
  intake,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  intake: IntakeDetail;
}) {
  const { api } = useAdminContext();
  const canReadProgrammes = useCan("academy.programmes.manage");
  const programmes = useProgrammes({ enabled: open && canReadProgrammes });
  const form = useForm<OfferValues>({
    resolver: zodResolver(offerSchema),
    defaultValues: { programmeId: "", capacity: "" },
  });
  const { error, clearError, submit } = useServerForm(form, ["programmeId", "capacity"]);
  useEffect(() => {
    if (open) {
      form.reset({ programmeId: "", capacity: "" });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const offered = new Set(intake.offerings.map((o) => o.programmeId));
  const options = (programmes.data ?? [])
    .filter((p) => p.status === "active" && !offered.has(p.id))
    .map((p) => ({ value: p.id, label: p.name }));

  const offer = useAdminMutation({
    mutationFn: (values: OfferValues) =>
      unwrap(
        api.POST("/v1/admin/academy/intakes/{intakeId}/offerings", {
          params: { path: { intakeId: intake.intake.id } },
          body: { programmeId: values.programmeId, capacity: capacityValue(values.capacity) },
        }),
      ),
    invalidates: [RESOURCES.intakes],
    success: "Programme added to the intake.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Offer a programme"
      description="Applicants choose from the programmes offered in an intake."
      submitLabel="Offer programme"
      pending={offer.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await offer.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <RecordSelectField
        control={form.control}
        name="programmeId"
        label="Programme"
        required
        placeholder={programmes.isLoading ? "Loading…" : "Choose a programme"}
        options={options}
        description={
          !canReadProgrammes
            ? "Choosing a programme needs permission to manage programmes. Ask an administrator who has it."
            : programmes.error && !programmes.data
              ? "The programmes couldn’t be loaded. Close this and try again."
              : programmes.data && options.length === 0
                ? "Every active programme is already offered. Create a programme first to offer another."
                : undefined
        }
      />
      <TextField
        control={form.control}
        name="capacity"
        label="Capacity"
        description={CAPACITY_HELP}
        inputProps={{ inputMode: "numeric", className: "w-40" }}
      />
    </FormDialog>
  );
}

const capacitySchema = z.object({ capacity: optionalCapacity });
type CapacityValues = z.input<typeof capacitySchema>;

/* Changes a programme offering's capacity. */
export function OfferingCapacityDialog({
  offering,
  onOpenChange,
}: {
  offering: Offering | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const value = offering?.capacity == null ? "" : String(offering.capacity);
  const form = useForm<CapacityValues>({ resolver: zodResolver(capacitySchema), defaultValues: { capacity: value } });
  const { error, clearError, submit } = useServerForm(form, ["capacity"]);
  useEffect(() => {
    if (offering) {
      form.reset({ capacity: value });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offering?.id]);

  const save = useAdminMutation({
    mutationFn: (values: CapacityValues) =>
      unwrap(
        api.PATCH("/v1/admin/academy/offerings/{offeringId}", {
          params: { path: { offeringId: offering!.id } },
          body: { capacity: capacityValue(values.capacity) },
        }),
      ),
    invalidates: [RESOURCES.intakes],
    success: "Capacity updated.",
  });

  return (
    <FormDialog
      open={offering !== null}
      onOpenChange={onOpenChange}
      title={`Capacity for ${offering?.programmeName ?? ""}`}
      description={
        offering ? `${offering.placesTaken} place${offering.placesTaken === 1 ? "" : "s"} taken so far.` : undefined
      }
      submitLabel="Save capacity"
      requiredNote={false}
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <TextField
        control={form.control}
        name="capacity"
        label="Capacity"
        description={CAPACITY_HELP}
        inputProps={{ inputMode: "numeric", className: "w-40" }}
      />
    </FormDialog>
  );
}

const ALL_PROGRAMMES = "all";
const feeSchema = z.object({
  scope: z.string().min(1),
  kind: z.enum(["registration", "tuition"]),
  amount: z
    .string()
    .trim()
    .min(1, "Enter the amount.")
    .regex(
      /^\d{1,3}(,\d{3})*(\.\d{1,2})?$|^\d+(\.\d{1,2})?$/,
      "Enter the amount as a number, for example 9,999 or 9999.00.",
    ),
});
type FeeValues = z.input<typeof feeSchema>;

/*
 * Sets a fee. Fees are never edited in place: setting a new amount replaces
 * the current fee, and applicants already charged keep the amount they owe.
 */
export function SetFeeDialog({
  open,
  onOpenChange,
  intake,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  intake: IntakeDetail;
  initial?: { kind: "registration" | "tuition"; offeringId: string | null };
}) {
  const { api } = useAdminContext();
  const defaults: FeeValues = {
    scope: initial?.offeringId ?? ALL_PROGRAMMES,
    kind: initial?.kind ?? "registration",
    amount: "",
  };
  const form = useForm<FeeValues>({ resolver: zodResolver(feeSchema), defaultValues: defaults });
  const { error, clearError, submit } = useServerForm(form, ["kind", "amount"]);
  useEffect(() => {
    if (open) {
      form.reset(defaults);
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = useAdminMutation({
    mutationFn: (values: FeeValues) =>
      unwrap(
        api.POST("/v1/admin/academy/fees", {
          body: {
            intakeId: intake.intake.id,
            offeringId: values.scope === ALL_PROGRAMMES ? null : values.scope,
            kind: values.kind,
            amount: values.amount.trim(),
          },
        }),
      ),
    invalidates: [RESOURCES.intakes],
    success: "Fee saved.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Set a fee"
      description="A fee for one programme overrides the intake-wide fee of the same kind. Applicants already charged keep what they owe."
      submitLabel="Save fee"
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <RecordSelectField
        control={form.control}
        name="kind"
        label="Fee"
        required
        placeholder="Choose a fee"
        options={[
          { value: "registration", label: "Registration fee" },
          { value: "tuition", label: "Tuition fee" },
        ]}
      />
      <RecordSelectField
        control={form.control}
        name="scope"
        label="Applies to"
        required
        placeholder="Choose"
        options={[
          { value: ALL_PROGRAMMES, label: "Every programme in this intake" },
          ...intake.offerings.map((o) => ({ value: o.id, label: o.programmeName })),
        ]}
      />
      <TextField
        control={form.control}
        name="amount"
        label="Amount (KSh)"
        description="In Kenyan shillings, for example 9,999 or 9999.00."
        required
        inputProps={{ inputMode: "decimal", className: "w-48" }}
      />
    </FormDialog>
  );
}

const classSchema = z
  .object({
    name: requiredName(),
    capacity: optionalCapacity,
    startsOn: optionalDate,
    endsOn: optionalDate,
    scheduleNotes: optionalText(),
  })
  .refine((v) => !v.startsOn || !v.endsOn || v.endsOn >= v.startsOn, {
    message: "A class must end on or after its start.",
    path: ["endsOn"],
  });
type ClassValues = z.input<typeof classSchema>;

const classDefaults = (c?: TrainingClass): ClassValues => ({
  name: c?.name ?? "",
  capacity: c?.capacity == null ? "" : String(c.capacity),
  startsOn: c?.startsOn ?? "",
  endsOn: c?.endsOn ?? "",
  scheduleNotes: c?.scheduleNotes ?? "",
});

/* Adds a class to a programme offering, or edits one (`trainingClass` given). */
export function ClassDialog({
  open,
  onOpenChange,
  offering,
  trainingClass,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  offering: Offering | null;
  trainingClass?: TrainingClass;
}) {
  const { api } = useAdminContext();
  const form = useForm<ClassValues>({
    resolver: zodResolver(classSchema),
    defaultValues: classDefaults(trainingClass),
  });
  const { error, clearError, submit } = useServerForm(form, [
    "name",
    "capacity",
    "startsOn",
    "endsOn",
    "scheduleNotes",
  ]);
  useEffect(() => {
    if (open) {
      form.reset(classDefaults(trainingClass));
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trainingClass?.id]);

  const save = useAdminMutation({
    mutationFn: (values: ClassValues) => {
      const body = {
        name: values.name.trim(),
        capacity: capacityValue(values.capacity),
        startsOn: values.startsOn || null,
        endsOn: values.endsOn || null,
        scheduleNotes: blankToNull(values.scheduleNotes),
      };
      return trainingClass
        ? unwrap(
            api.PATCH("/v1/admin/academy/classes/{classId}", { params: { path: { classId: trainingClass.id } }, body }),
          )
        : unwrap(
            api.POST("/v1/admin/academy/offerings/{offeringId}/classes", {
              params: { path: { offeringId: offering!.id } },
              body,
            }),
          );
    },
    invalidates: [RESOURCES.intakes, RESOURCES.classOptions],
    success: trainingClass ? "Class updated." : "Class added.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={trainingClass ? "Edit class" : `Add a class to ${offering?.programmeName ?? "this programme"}`}
      description="Enrolled students are assigned to classes. Dates and schedule are optional until they're known."
      submitLabel={trainingClass ? "Save changes" : "Add class"}
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
      wide
    >
      <TextField control={form.control} name="name" label="Name" required />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField control={form.control} name="startsOn" label="Starts" inputProps={{ type: "date" }} />
        <TextField control={form.control} name="endsOn" label="Ends" inputProps={{ type: "date" }} />
      </div>
      <TextField
        control={form.control}
        name="capacity"
        label="Capacity"
        description="Most students in this class. Leave empty for no class limit."
        inputProps={{ inputMode: "numeric", className: "w-40" }}
      />
      <TextAreaField
        control={form.control}
        name="scheduleNotes"
        label="Schedule notes"
        description="For example, days and times."
      />
    </FormDialog>
  );
}
