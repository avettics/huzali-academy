"use client";

import { useId } from "react";
import {
  Controller,
  type Control,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";

import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";

/*
 * One labelled form field: react-hook-form Controller + shadcn Field.
 * Wires the label, description and error to the control (id,
 * aria-invalid, aria-describedby) so every input is announced correctly.
 *
 *   <FormField control={form.control} name="displayName" label="Name" required
 *     render={(field, aria) => <Input {...field} {...aria} />} />
 */
export function FormField<TValues extends FieldValues, TName extends FieldPath<TValues>>({
  control,
  name,
  label,
  description,
  required = false,
  orientation,
  render,
}: {
  control: Control<TValues>;
  name: TName;
  label: React.ReactNode;
  description?: React.ReactNode;
  required?: boolean;
  orientation?: "vertical" | "horizontal" | "responsive";
  render: (
    field: ControllerRenderProps<TValues, TName>,
    aria: { id: string; "aria-invalid": boolean; "aria-describedby"?: string; "aria-required"?: boolean },
  ) => React.ReactNode;
}) {
  const id = useId();
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const describedBy = [description ? descriptionId : null, fieldState.error ? errorId : null]
          .filter(Boolean)
          .join(" ");
        return (
          <Field data-invalid={fieldState.invalid || undefined} orientation={orientation}>
            <FieldLabel htmlFor={id}>
              {label}
              {required && (
                <span className="text-destructive" aria-hidden>
                  *
                </span>
              )}
            </FieldLabel>
            {render(field, {
              id,
              "aria-invalid": fieldState.invalid,
              "aria-describedby": describedBy || undefined,
              "aria-required": required || undefined,
            })}
            {description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
            {fieldState.error && <FieldError id={errorId} errors={[fieldState.error]} />}
          </Field>
        );
      }}
    />
  );
}

/* Explains the asterisk once per form. */
export function RequiredFieldsNote() {
  return (
    <p className="text-sm text-muted-foreground">
      Fields marked <span className="text-destructive">*</span> are required.
    </p>
  );
}
