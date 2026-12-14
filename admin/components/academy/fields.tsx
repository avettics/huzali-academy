"use client";

import { useMemo } from "react";
import type { Control, FieldPath, FieldValues } from "react-hook-form";

import { FormField } from "@/components/forms/form-field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { timeZoneOptions } from "@/lib/academy/form-schemas";

type Common<T extends FieldValues, N extends FieldPath<T>> = {
  control: Control<T>;
  name: N;
  label: React.ReactNode;
  description?: React.ReactNode;
  required?: boolean;
};

export function TextField<T extends FieldValues, N extends FieldPath<T>>({
  inputProps,
  ...props
}: Common<T, N> & { inputProps?: React.ComponentProps<typeof Input> }) {
  return (
    <FormField
      {...props}
      render={(field, aria) => <Input {...field} value={field.value ?? ""} {...aria} {...inputProps} />}
    />
  );
}

export function TextAreaField<T extends FieldValues, N extends FieldPath<T>>({
  rows = 3,
  ...props
}: Common<T, N> & { rows?: number }) {
  return (
    <FormField
      {...props}
      render={(field, aria) => <Textarea {...field} value={field.value ?? ""} rows={rows} {...aria} />}
    />
  );
}

/*
 * Slug: filled from the name while the administrator hasn't typed one
 * (the caller tracks that with `onEdited`), editable at any time.
 */
export function SlugField<T extends FieldValues, N extends FieldPath<T>>({
  onEdited,
  ...props
}: Common<T, N> & { onEdited: () => void }) {
  return (
    <FormField
      {...props}
      description={props.description ?? "Lowercase letters, numbers and hyphens. Must be unique."}
      render={(field, aria) => (
        <Input
          {...field}
          {...aria}
          value={field.value ?? ""}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => {
            onEdited();
            field.onChange(event);
          }}
        />
      )}
    />
  );
}

export function TimeZoneField<T extends FieldValues, N extends FieldPath<T>>(props: Common<T, N>) {
  const zones = useMemo(() => timeZoneOptions(), []);
  return (
    <FormField
      {...props}
      render={(field, aria) => (
        <Select
          items={zones.map((zone) => ({ label: zone.replace(/_/g, " "), value: zone }))}
          value={field.value ?? null}
          onValueChange={(value) => field.onChange(value ?? "")}
        >
          <SelectTrigger
            id={aria.id}
            aria-invalid={aria["aria-invalid"]}
            aria-describedby={aria["aria-describedby"]}
            className="w-full"
          >
            <SelectValue placeholder="Choose a time zone" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {zones.map((zone) => (
                <SelectItem key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
    />
  );
}

/* A choice from records (edition, location, programme). */
export function RecordSelectField<T extends FieldValues, N extends FieldPath<T>>({
  options,
  placeholder,
  ...props
}: Common<T, N> & { options: { value: string; label: string; disabled?: boolean }[]; placeholder: string }) {
  return (
    <FormField
      {...props}
      render={(field, aria) => (
        <Select
          items={options.map(({ value, label }) => ({ value, label }))}
          value={field.value || null}
          onValueChange={(value) => field.onChange(value ?? "")}
        >
          <SelectTrigger
            id={aria.id}
            aria-invalid={aria["aria-invalid"]}
            aria-describedby={aria["aria-describedby"]}
            className="w-full"
          >
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
    />
  );
}
