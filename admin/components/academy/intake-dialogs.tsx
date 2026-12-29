"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { RecordSelectField, SlugField, TextField, TimeZoneField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useCan } from "@/components/shared/require-permission";
import { useServerForm } from "@/hooks/use-server-form";
import { capacityValue, optionalCapacity, optionalDate, requiredName, slugField } from "@/lib/academy/form-schemas";
import { useEditions, useLocations } from "@/lib/academy/queries";
import { unwrap } from "@/lib/api/client";
import type { Intake } from "@/lib/api/types";
import { slugify } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const windowRule = (v: { enrollmentOpensOn: string; enrollmentClosesOn: string }) =>
  !v.enrollmentOpensOn || !v.enrollmentClosesOn || v.enrollmentClosesOn >= v.enrollmentOpensOn;
const windowMessage = {
  message: "Applications must close on or after the day they open.",
  path: ["enrollmentClosesOn"],
};

const DATE_HELP = "Inclusive, in the intake's time zone: open from the start of the first day to the end of the last.";

const createSchema = z
  .object({
    editionId: z.string().min(1, "Choose an edition."),
    locationId: z.string().min(1, "Choose a location."),
    name: requiredName(),
    slug: slugField,
    enrollmentOpensOn: optionalDate,
    enrollmentClosesOn: optionalDate,
    capacity: optionalCapacity,
  })
  .refine(windowRule, windowMessage);
type CreateValues = z.input<typeof createSchema>;
const CREATE_FIELDS = [
  "editionId",
  "locationId",
  "name",
  "slug",
  "enrollmentOpensOn",
  "enrollmentClosesOn",
  "capacity",
] as const;

/*
 * Creates a draft intake. Nothing is public until it's published, and
 * publishing checks that the intake is complete. Its time zone starts as
 * the location's and can be changed in the intake's settings.
 */
export function NewIntakeDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (intake: { id: string }) => void;
}) {
  const { api } = useAdminContext();
  const canReadEditions = useCan("academy.editions.manage");
  const canReadLocations = useCan("academy.locations.manage");
  const editions = useEditions({ enabled: open && canReadEditions });
  const locations = useLocations({ enabled: open && canReadLocations });
  const empty: CreateValues = {
    editionId: "",
    locationId: "",
    name: "",
    slug: "",
    enrollmentOpensOn: "",
    enrollmentClosesOn: "",
    capacity: "",
  };
  const form = useForm<CreateValues>({ resolver: zodResolver(createSchema), defaultValues: empty });
  const { error, clearError, submit } = useServerForm(form, CREATE_FIELDS);
  const slugEdited = useRef(false);
  const name = useWatch({ control: form.control, name: "name" });

  useEffect(() => {
    if (open) {
      form.reset(empty);
      clearError();
      slugEdited.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!slugEdited.current) form.setValue("slug", slugify(name ?? ""));
  }, [name, form]);

  const create = useAdminMutation({
    mutationFn: (values: CreateValues) =>
      unwrap(
        api.POST("/v1/admin/academy/intakes", {
          body: {
            editionId: values.editionId,
            locationId: values.locationId,
            name: values.name.trim(),
            slug: values.slug.trim(),
            enrollmentOpensOn: values.enrollmentOpensOn || null,
            enrollmentClosesOn: values.enrollmentClosesOn || null,
            capacity: capacityValue(values.capacity),
          },
        }),
      ),
    invalidates: [RESOURCES.intakes],
    success: "Draft intake created.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New intake"
      description="Creates a draft. Nothing is shown publicly until the intake is published."
      submitLabel="Create draft intake"
      pending={create.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        const intake = await create.mutateAsync(values);
        onOpenChange(false);
        onCreated(intake);
      })}
      wide
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <RecordSelectField
          control={form.control}
          name="editionId"
          label="Edition"
          required
          placeholder={editions.isLoading ? "Loading…" : "Choose an edition"}
          options={(editions.data ?? [])
            .filter((e) => e.status === "planned" || e.status === "active")
            .map((e) => ({ value: e.id, label: e.name }))}
          description={
            !canReadEditions
              ? "Choosing an edition needs permission to manage editions. Ask an administrator who has it."
              : editions.error && !editions.data
                ? "The editions couldn’t be loaded. Close this and try again."
                : editions.data && !editions.data.some((e) => e.status === "planned" || e.status === "active")
                  ? "Create a planned or active edition first."
                  : undefined
          }
        />
        <RecordSelectField
          control={form.control}
          name="locationId"
          label="Location"
          required
          placeholder={locations.isLoading ? "Loading…" : "Choose a location"}
          options={(locations.data ?? [])
            .filter((l) => l.status === "active")
            .map((l) => ({ value: l.id, label: l.name }))}
          description={
            !canReadLocations
              ? "Choosing a location needs permission to manage locations. Ask an administrator who has it."
              : locations.error && !locations.data
                ? "The locations couldn’t be loaded. Close this and try again."
                : locations.data && !locations.data.some((l) => l.status === "active")
                  ? "Add a location first."
                  : undefined
          }
        />
      </div>
      <TextField control={form.control} name="name" label="Name" required />
      <SlugField
        control={form.control}
        name="slug"
        label="Slug"
        required
        description="Used in the intake's public web address once published. Lowercase letters, numbers and hyphens."
        onEdited={() => (slugEdited.current = true)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          control={form.control}
          name="enrollmentOpensOn"
          label="Applications open"
          inputProps={{ type: "date" }}
        />
        <TextField
          control={form.control}
          name="enrollmentClosesOn"
          label="Applications close"
          inputProps={{ type: "date" }}
        />
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">{DATE_HELP} Both dates are needed before publishing.</p>
      <TextField
        control={form.control}
        name="capacity"
        label="Intake capacity"
        description="Most students across all programmes. Leave empty for no intake-wide limit."
        inputProps={{ inputMode: "numeric", className: "w-40" }}
      />
    </FormDialog>
  );
}

const settingsSchema = z
  .object({
    name: requiredName(),
    slug: slugField,
    timeZone: z.string().min(1, "Choose a time zone."),
    enrollmentOpensOn: optionalDate,
    enrollmentClosesOn: optionalDate,
    capacity: optionalCapacity,
  })
  .refine(windowRule, windowMessage);
type SettingsValues = z.input<typeof settingsSchema>;
const SETTINGS_FIELDS = ["name", "slug", "timeZone", "enrollmentOpensOn", "enrollmentClosesOn", "capacity"] as const;

const settingsDefaults = (intake: Intake): SettingsValues => ({
  name: intake.name,
  slug: intake.slug,
  timeZone: intake.timeZone,
  enrollmentOpensOn: intake.enrollmentOpensOn ?? "",
  enrollmentClosesOn: intake.enrollmentClosesOn ?? "",
  capacity: intake.capacity === null ? "" : String(intake.capacity),
});

/* Edits an intake's name, web address, dates, time zone and capacity. */
export function IntakeSettingsDialog({
  open,
  onOpenChange,
  intake,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  intake: Intake;
}) {
  const { api } = useAdminContext();
  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: settingsDefaults(intake),
  });
  const { error, clearError, submit } = useServerForm(form, SETTINGS_FIELDS);
  useEffect(() => {
    if (open) {
      form.reset(settingsDefaults(intake));
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, intake.id]);

  const save = useAdminMutation({
    mutationFn: (values: SettingsValues) =>
      unwrap(
        api.PATCH("/v1/admin/academy/intakes/{intakeId}", {
          params: { path: { intakeId: intake.id } },
          body: {
            name: values.name.trim(),
            slug: values.slug.trim(),
            timeZone: values.timeZone,
            enrollmentOpensOn: values.enrollmentOpensOn || null,
            enrollmentClosesOn: values.enrollmentClosesOn || null,
            capacity: capacityValue(values.capacity),
          },
        }),
      ),
    invalidates: [RESOURCES.intakes],
    success: "Intake settings saved.",
  });

  const live = intake.status === "published" || intake.status === "suspended";
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Intake settings"
      description={
        live
          ? "This intake is live: changes to its dates and capacity affect who can apply from now on."
          : "Changes are saved to the draft; nothing is public until the intake is published."
      }
      submitLabel="Save settings"
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
      wide
    >
      <TextField control={form.control} name="name" label="Name" required />
      <SlugField control={form.control} name="slug" label="Slug" required onEdited={() => undefined} />
      <TimeZoneField control={form.control} name="timeZone" label="Time zone" required />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          control={form.control}
          name="enrollmentOpensOn"
          label="Applications open"
          inputProps={{ type: "date" }}
        />
        <TextField
          control={form.control}
          name="enrollmentClosesOn"
          label="Applications close"
          inputProps={{ type: "date" }}
        />
      </div>
      <p className="-mt-2 text-sm text-muted-foreground">{DATE_HELP}</p>
      <TextField
        control={form.control}
        name="capacity"
        label="Intake capacity"
        description="Most students across all programmes. Leave empty for no intake-wide limit."
        inputProps={{ inputMode: "numeric", className: "w-40" }}
      />
    </FormDialog>
  );
}
