"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { SlugField, TextAreaField, TextField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { useServerForm } from "@/hooks/use-server-form";
import { blankToNull, optionalText, requiredName, slugField } from "@/lib/academy/form-schemas";
import { unwrap } from "@/lib/api/client";
import type { CurriculumModule, Programme } from "@/lib/api/types";
import { slugify } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const programmeSchema = z.object({ name: requiredName(), slug: slugField, summary: optionalText() });
type ProgrammeValues = z.input<typeof programmeSchema>;

const programmeDefaults = (p?: Pick<Programme, "name" | "slug" | "summary">): ProgrammeValues => ({
  name: p?.name ?? "",
  slug: p?.slug ?? "",
  summary: p?.summary ?? "",
});

/* Create a programme, or edit one (`programme` given). Calls `onSaved` with the saved programme. */
export function ProgrammeDialog({
  open,
  onOpenChange,
  programme,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  programme?: Pick<Programme, "id" | "name" | "slug" | "summary">;
  onSaved?: (saved: Programme) => void;
}) {
  const { api } = useAdminContext();
  const form = useForm<ProgrammeValues>({
    resolver: zodResolver(programmeSchema),
    defaultValues: programmeDefaults(programme),
  });
  const { error, clearError, submit } = useServerForm(form, ["name", "slug", "summary"]);
  const slugEdited = useRef(Boolean(programme));
  const name = useWatch({ control: form.control, name: "name" });

  useEffect(() => {
    if (open) {
      form.reset(programmeDefaults(programme));
      clearError();
      slugEdited.current = Boolean(programme);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, programme?.id]);
  useEffect(() => {
    if (!slugEdited.current) form.setValue("slug", slugify(name ?? ""));
  }, [name, form]);

  const save = useAdminMutation({
    mutationFn: async (values: ProgrammeValues) => {
      const body = { name: values.name.trim(), slug: values.slug.trim(), summary: blankToNull(values.summary) };
      return programme
        ? unwrap(
            api.PATCH("/v1/admin/academy/programmes/{programmeId}", {
              params: { path: { programmeId: programme.id } },
              body,
            }),
          )
        : unwrap(api.POST("/v1/admin/academy/programmes", { body }));
    },
    invalidates: [RESOURCES.programmes, RESOURCES.intakes],
    success: programme ? "Programme updated." : "Programme created.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={programme ? "Edit programme" : "New programme"}
      description="A course the Academy teaches. Offer it in an intake to accept applications for it."
      submitLabel={programme ? "Save changes" : "Create programme"}
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        const saved = await save.mutateAsync(values);
        onOpenChange(false);
        onSaved?.(saved as Programme);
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
      <TextAreaField
        control={form.control}
        name="summary"
        label="Summary"
        description="A short description of the programme."
      />
    </FormDialog>
  );
}

const moduleSchema = z.object({ title: requiredName(160, "a title"), description: optionalText() });
type ModuleValues = z.input<typeof moduleSchema>;

/* Add a curriculum module to a programme, or edit one (`module` given). */
export function CurriculumModuleDialog({
  open,
  onOpenChange,
  programmeId,
  module,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  programmeId: string;
  module?: CurriculumModule;
}) {
  const { api } = useAdminContext();
  const defaults = { title: module?.title ?? "", description: module?.description ?? "" };
  const form = useForm<ModuleValues>({ resolver: zodResolver(moduleSchema), defaultValues: defaults });
  const { error, clearError, submit } = useServerForm(form, ["title", "description"]);
  useEffect(() => {
    if (open) {
      form.reset(defaults);
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, module?.id]);

  const save = useAdminMutation({
    mutationFn: async (values: ModuleValues) => {
      const body = { title: values.title.trim(), description: blankToNull(values.description) };
      return module
        ? unwrap(
            api.PATCH("/v1/admin/academy/curriculum/{moduleId}", { params: { path: { moduleId: module.id } }, body }),
          )
        : unwrap(
            api.POST("/v1/admin/academy/programmes/{programmeId}/curriculum", {
              params: { path: { programmeId } },
              body,
            }),
          );
    },
    invalidates: [RESOURCES.programmes],
    success: module ? "Module updated." : "Module added.",
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={module ? "Edit module" : "Add a module"}
      submitLabel={module ? "Save changes" : "Add module"}
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
    >
      <TextField control={form.control} name="title" label="Title" required />
      <TextAreaField control={form.control} name="description" label="Description" />
    </FormDialog>
  );
}
