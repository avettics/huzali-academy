"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { SlugField, TextAreaField, TextField, TimeZoneField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useServerForm } from "@/hooks/use-server-form";
import { blankToNull, optionalText, requiredName, slugField } from "@/lib/academy/form-schemas";
import { unwrap } from "@/lib/api/client";
import type { Location } from "@/lib/api/types";
import { DISPLAY_TIME_ZONE, slugify } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const schema = z.object({
  name: requiredName(),
  slug: slugField,
  area: optionalText(),
  city: requiredName(120, "a city"),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, "Enter the two-letter country code, for example KE."),
  address: optionalText(),
  timeZone: z.string().min(1, "Choose a time zone."),
});
type Values = z.input<typeof schema>;
const FIELDS = ["name", "slug", "area", "city", "countryCode", "address", "timeZone"] as const;

function defaults(location?: Location): Values {
  return {
    name: location?.name ?? "",
    slug: location?.slug ?? "",
    area: location?.area ?? "",
    city: location?.city ?? "",
    countryCode: location?.countryCode ?? "KE",
    address: location?.address ?? "",
    timeZone: location?.timeZone ?? DISPLAY_TIME_ZONE,
  };
}

/* Create a training location, or edit one (`location` given). */
export function LocationDialog({
  open,
  onOpenChange,
  location,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  location?: Location;
}) {
  const { api } = useAdminContext();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(location) });
  const { error, clearError, submit } = useServerForm(form, FIELDS);
  const slugEdited = useRef(Boolean(location));
  const name = useWatch({ control: form.control, name: "name" });

  useEffect(() => {
    if (open) {
      form.reset(defaults(location));
      clearError();
      slugEdited.current = Boolean(location);
    }
    // Reset only when the dialog opens or switches record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, location?.id]);

  useEffect(() => {
    if (!slugEdited.current) form.setValue("slug", slugify(name ?? ""), { shouldValidate: false });
  }, [name, form]);

  const save = useAdminMutation({
    mutationFn: async (values: Values) => {
      const body = {
        name: values.name.trim(),
        slug: values.slug.trim(),
        area: blankToNull(values.area),
        city: values.city.trim(),
        countryCode: values.countryCode.trim().toUpperCase(),
        address: blankToNull(values.address),
        timeZone: values.timeZone,
      };
      return location
        ? unwrap(
            api.PATCH("/v1/admin/academy/locations/{locationId}", {
              params: { path: { locationId: location.id } },
              body,
            }),
          )
        : unwrap(api.POST("/v1/admin/academy/locations", { body }));
    },
    invalidates: [RESOURCES.locations, RESOURCES.intakes],
    success: location ? "Location updated." : "Location created.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={location ? "Edit location" : "New location"}
      description="Where training takes place. New intakes here use its time zone unless you choose another."
      submitLabel={location ? "Save changes" : "Create location"}
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
      wide
    >
      <TextField control={form.control} name="name" label="Name" required />
      <SlugField
        control={form.control}
        name="slug"
        label="Slug"
        required
        onEdited={() => (slugEdited.current = true)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField control={form.control} name="area" label="Area" description="For example, a neighbourhood." />
        <TextField control={form.control} name="city" label="City" required />
      </div>
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <TextField
          control={form.control}
          name="countryCode"
          label="Country"
          required
          inputProps={{ maxLength: 2, autoCapitalize: "characters" }}
        />
        <TimeZoneField control={form.control} name="timeZone" label="Time zone" required />
      </div>
      <TextAreaField control={form.control} name="address" label="Address" rows={2} />
    </FormDialog>
  );
}
