"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { Controller, useForm, type Control, type FieldPath } from "react-hook-form";
import { z } from "zod";

import { TextField } from "@/components/academy/fields";
import { FormDialog } from "@/components/forms/form-dialog";
import { FieldError } from "@/components/ui/field";
import { useServerForm } from "@/hooks/use-server-form";
import { requiredName } from "@/lib/academy/form-schemas";
import { unwrap } from "@/lib/api/client";
import type { AdminUser } from "@/lib/api/types";
import type { Permission } from "@/lib/permissions/permissions";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";

import { PermissionPicker } from "./permission-picker";
import { RESOURCES } from "@/lib/query/keys";

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(254),
  displayName: requiredName(120, "their name"),
  permissions: z.array(z.string()).min(1, "Choose at least one permission."),
});
type InviteValues = z.input<typeof inviteSchema>;

/*
 * Invites an administrator: Huzali records the invitation and Clerk emails
 * a sign-up link. Access starts only when they sign up with that verified
 * email address, and only with the permissions chosen here.
 */
export function InviteAdminDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { api } = useAdminContext();
  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", displayName: "", permissions: [] },
  });
  const { error, clearError, submit } = useServerForm(form, ["email", "displayName", "permissions"]);
  useEffect(() => {
    if (open) {
      form.reset({ email: "", displayName: "", permissions: [] });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const invite = useAdminMutation({
    mutationFn: (values: InviteValues) =>
      unwrap(
        api.POST("/v1/admin/invitations", {
          body: {
            email: values.email.trim().toLowerCase(),
            displayName: values.displayName.trim(),
            permissions: values.permissions as Permission[],
          },
        }),
      ),
    invalidates: [RESOURCES.invitations],
    success: (_, values) => `Invitation sent to ${values.email.trim().toLowerCase()}.`,
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Invite an administrator"
      description="They'll receive an email with a sign-up link. They get only the permissions you choose here, and you can change them later."
      submitLabel="Send invitation"
      pendingLabel="Sending…"
      pending={invite.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await invite.mutateAsync(values);
        onOpenChange(false);
      })}
      wide
    >
      <TextField
        control={form.control}
        name="email"
        label="Email address"
        required
        inputProps={{ type: "email", autoComplete: "off", autoCapitalize: "none", spellCheck: false }}
      />
      <TextField control={form.control} name="displayName" label="Name" required />
      <PermissionsField control={form.control} />
    </FormDialog>
  );
}

function PermissionsField<T extends { permissions: string[] }>({ control }: { control: Control<T> }) {
  return (
    <Controller
      control={control}
      name={"permissions" as FieldPath<T>}
      render={({ field, fieldState }) => (
        <div className="flex flex-col gap-2">
          <PermissionPicker value={field.value as string[]} onChange={field.onChange} invalid={fieldState.invalid} />
          {fieldState.error && <FieldError errors={[fieldState.error]} />}
        </div>
      )}
    />
  );
}

const permissionsSchema = z.object({ permissions: z.array(z.string()) });
type PermissionValues = z.input<typeof permissionsSchema>;

/* Replaces an administrator's permissions. Takes effect on their next request. */
export function EditPermissionsDialog({
  admin,
  onOpenChange,
}: {
  admin: AdminUser | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { api } = useAdminContext();
  const form = useForm<PermissionValues>({
    resolver: zodResolver(permissionsSchema),
    defaultValues: { permissions: admin?.permissions ?? [] },
  });
  const { error, clearError, submit } = useServerForm(form, ["permissions"]);
  useEffect(() => {
    if (admin) {
      form.reset({ permissions: admin.permissions });
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin?.id]);

  const save = useAdminMutation({
    mutationFn: (values: PermissionValues) =>
      unwrap(
        api.PUT("/v1/admin/users/{adminUserId}/permissions", {
          params: { path: { adminUserId: admin!.id } },
          body: { permissions: values.permissions as Permission[] },
        }),
      ),
    invalidates: [RESOURCES.administrators],
    success: `Permissions updated for ${admin?.displayName ?? "the administrator"}.`,
  });

  return (
    <FormDialog
      open={admin !== null}
      onOpenChange={onOpenChange}
      title={`Permissions for ${admin?.displayName ?? ""}`}
      description="Changes apply to their next request. At least one active administrator must keep the permission to manage administrators."
      submitLabel="Save permissions"
      requiredNote={false}
      pending={save.isPending}
      error={error}
      onSubmit={submit(async (values) => {
        await save.mutateAsync(values);
        onOpenChange(false);
      })}
      wide
    >
      <PermissionsField control={form.control} />
    </FormDialog>
  );
}
