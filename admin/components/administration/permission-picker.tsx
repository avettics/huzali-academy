"use client";

import { InlineError } from "@/components/shared/inline-error";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { usePermissionCatalogue } from "@/lib/administration/queries";
import type { Permission } from "@/lib/permissions/permissions";

const NAMESPACE_TITLES: Record<string, string> = { academy: "Academy", platform: "Platform" };

/*
 * Permission checkboxes, grouped by area, each with what it allows (from the
 * API's catalogue, so the wording matches what the API enforces).
 */
export function PermissionPicker({
  value,
  onChange,
  disabled,
  invalid,
}: {
  value: readonly string[];
  onChange: (next: Permission[]) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const catalogue = usePermissionCatalogue();
  if (!catalogue.data && catalogue.error) {
    return (
      <InlineError
        message="The permissions couldn’t be loaded."
        error={catalogue.error}
        onRetry={() => catalogue.refetch()}
      />
    );
  }
  if (!catalogue.data) {
    return (
      <div className="flex flex-col gap-2" aria-busy>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    );
  }
  const groups = Object.entries(
    catalogue.data.reduce<Record<string, typeof catalogue.data>>((acc, p) => {
      (acc[p.namespace] ??= []).push(p);
      return acc;
    }, {}),
  );
  const selected = new Set(value);
  const toggle = (key: Permission, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    onChange(catalogue.data.map((p) => p.key).filter((k) => next.has(k)));
  };

  return (
    <div className="flex flex-col gap-5">
      {groups.map(([namespace, permissions]) => (
        <FieldSet key={namespace}>
          <FieldLegend variant="label">{NAMESPACE_TITLES[namespace] ?? namespace}</FieldLegend>
          <div className="flex flex-col gap-3">
            {permissions.map((p) => {
              const id = `permission-${p.key}`;
              return (
                <Field key={p.key} orientation="horizontal">
                  <Checkbox
                    id={id}
                    checked={selected.has(p.key)}
                    onCheckedChange={(checked) => toggle(p.key, checked === true)}
                    disabled={disabled}
                    aria-invalid={invalid || undefined}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor={id} className="font-normal">
                      {p.description}
                    </FieldLabel>
                    <FieldDescription className="font-mono text-xs">{p.key}</FieldDescription>
                  </FieldContent>
                </Field>
              );
            })}
          </div>
        </FieldSet>
      ))}
    </div>
  );
}
