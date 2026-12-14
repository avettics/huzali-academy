"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { SlugField, TextField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useServerForm } from "@/hooks/use-server-form";
import { requiredName, slugField } from "@/lib/academy/form-schemas";
import { unwrap } from "@/lib/api/client";
import type { Edition } from "@/lib/api/types";
import { slugify } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const schema = z.object({
  name: requiredName(),
  slug: slugField,
  sequence: z
    .string()
    .trim()
    .regex(/^\d+$/, "Enter the edition number, for example 3.")
    .refine((v) => Number(v) >= 1 && Number(v) <= 1000, "Enter a number from 1 to 1,000."),
});
type Values = z.input<typeof schema>;

function defaults(edition?: Edition): Values {
  return { name: edition?.name ?? "", slug: edition?.slug ?? "", sequence: edition ? String(edition.sequence) : "" };
}

/* Create an Academy edition, or edit one (`edition` given). */
export function EditionDialog({
  open,
  onOpenChange,
  edition,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edition?: Edition;
}) {
  const { api } = useAdminContext();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(edition) });
  const { error, clearError, submit } = useServerForm(form, ["name", "slug", "sequence"]);
  const slugEdited = useRef(Boolean(edition));
  const name = useWatch({ control: form.control, name: "name" });

  useEffect(() => {
    if (open) {
      form.reset(defaults(edition));
      clearError();
      slugEdited.current = Boolean(edition);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, edition?.id]);
  useEffect(() => {
    if (!slugEdited.current) form.setValue("slug", slugify(name ?? ""));
  }, [name, form]);

  const save = useAdminMutation({
    mutationFn: async (values: Values) => {
      const body = { name: values.name.trim(), slug: values.slug.trim(), sequence: Number(values.sequence) };
      return edition
        ? unwrap(
            api.PATCH("/v1/admin/academy/editions/{editionId}", { params: { path: { editionId: edition.id } }, body }),
          )
        : unwrap(api.POST("/v1/admin/academy/editions", { body }));
    },
    invalidates: [RESOURCES.editions, RESOURCES.intakes],
    success: edition ? "Edition updated." : "Edition created.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={edition ? "Edit edition" : "New edition"}
      description="An edition groups the intakes of one Academy season, for example the 3rd Edition."
      submitLabel={edition ? "Save changes" : "Create edition"}
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <TextField control={form.control} name="name" label="Name" required />
      <SlugField
        control={form.control}
        name="slug"
        label="Slug"
        required
        onEdited={() => (slugEdited.current = true)}
      />
      <TextField
        control={form.control}
        name="sequence"
        label="Edition number"
        description="Orders editions; each number is used once."
        required
        inputProps={{ inputMode: "numeric", className: "w-32" }}
      />
    </FormDialog>
  );
}
