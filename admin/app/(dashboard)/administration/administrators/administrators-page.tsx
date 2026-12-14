"use client";

import { KeyRoundIcon, PauseCircleIcon, PlayCircleIcon, UserPlusIcon, XCircleIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { EditPermissionsDialog, InviteAdminDialog } from "@/components/administration/admin-dialogs";
import { DataTable, dataTableColumns, type DataTableColumn } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/column-header";
import { DataTableRowActions } from "@/components/data-table/row-actions";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { Page, PageHeader, PageSection } from "@/components/shared/page";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useAdminInvitations, useAdministrators } from "@/lib/administration/queries";
import { unwrap } from "@/lib/api/client";
import type { AdminInvitation, AdminUser } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

const ADMIN_STATUS: Record<AdminUser["status"], { label: string; tone: StatusTone }> = {
  active: { label: "Active", tone: "success" },
  suspended: { label: "Suspended", tone: "warning" },
};
const INVITATION_STATUS: Record<AdminInvitation["status"], { label: string; tone: StatusTone }> = {
  pending: { label: "Pending", tone: "info" },
  accepted: { label: "Accepted", tone: "success" },
  revoked: { label: "Revoked", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
};

const adminCol = dataTableColumns<AdminUser>();
const inviteCol = dataTableColumns<AdminInvitation>();

type StatusChange = { admin: AdminUser; to: "suspend" | "reactivate" };

export function AdministratorsPage() {
  const { api, identity } = useAdminContext();
  const admins = useAdministrators();
  const invitations = useAdminInvitations();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [statusChange, setStatusChange] = useState<StatusChange | null>(null);
  const [reason, setReason] = useState("");
  const [revoking, setRevoking] = useState<AdminInvitation | null>(null);

  const changeStatus = useAdminMutation({
    mutationFn: ({ admin, to }: StatusChange) => {
      const body = { reason: reason.trim() || null };
      const path = { adminUserId: admin.id };
      return to === "suspend"
        ? unwrap(api.POST("/v1/admin/users/{adminUserId}/suspension", { params: { path }, body }))
        : unwrap(api.POST("/v1/admin/users/{adminUserId}/reactivation", { params: { path }, body }));
    },
    invalidates: [RESOURCES.administrators],
    success: (_, { admin, to }) => `${admin.displayName} ${to === "suspend" ? "suspended" : "reactivated"}.`,
  });
  const revoke = useAdminMutation({
    mutationFn: (invitation: AdminInvitation) =>
      unwrap(api.DELETE("/v1/admin/invitations/{invitationId}", { params: { path: { invitationId: invitation.id } } })),
    invalidates: [RESOURCES.invitations],
    success: (_, invitation) => `Invitation to ${invitation.email} revoked.`,
  });

  const adminColumns: DataTableColumn<AdminUser>[] = useMemo(
    () =>
      adminCol.columns([
        adminCol.accessor("displayName", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
          cell: ({ row }) => (
            <div className="flex flex-col">
              <span className="font-medium">
                {row.original.displayName}
                {row.original.id === identity.adminUserId && (
                  <span className="font-normal text-muted-foreground"> (you)</span>
                )}
              </span>
              <span className="text-muted-foreground">{row.original.email}</span>
            </div>
          ),
        }),
        adminCol.accessor("permissions", {
          header: "Permissions",
          enableSorting: false,
          cell: ({ row }) => {
            const count = row.original.permissions.length;
            return `${count} ${count === 1 ? "permission" : "permissions"}`;
          },
        }),
        adminCol.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = ADMIN_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
        adminCol.accessor("createdAt", {
          header: ({ column }) => <DataTableColumnHeader column={column} title="Added" />,
          cell: ({ row }) => formatDateTime(row.original.createdAt),
        }),
        adminCol.display({
          id: "actions",
          enableHiding: false,
          cell: ({ row }) => {
            const admin = row.original;
            if (admin.id === identity.adminUserId) return null;
            return (
              <div className="flex justify-end">
                <DataTableRowActions label={`Actions for ${admin.displayName}`}>
                  <DropdownMenuItem onClick={() => setEditing(admin)}>
                    <KeyRoundIcon />
                    Change permissions
                  </DropdownMenuItem>
                  {admin.status === "active" ? (
                    <DropdownMenuItem onClick={() => setStatusChange({ admin, to: "suspend" })}>
                      <PauseCircleIcon />
                      Suspend
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => setStatusChange({ admin, to: "reactivate" })}>
                      <PlayCircleIcon />
                      Reactivate
                    </DropdownMenuItem>
                  )}
                </DataTableRowActions>
              </div>
            );
          },
        }),
      ]),
    [identity.adminUserId],
  );

  const invitationColumns: DataTableColumn<AdminInvitation>[] = useMemo(
    () =>
      inviteCol.columns([
        inviteCol.accessor("email", {
          header: "Invited",
          enableSorting: false,
          cell: ({ row }) => (
            <div className="flex flex-col">
              <span className="font-medium">{row.original.displayName}</span>
              <span className="text-muted-foreground">{row.original.email}</span>
            </div>
          ),
        }),
        inviteCol.accessor("status", {
          header: "Status",
          enableSorting: false,
          cell: ({ row }) => {
            const status = INVITATION_STATUS[row.original.status];
            return <StatusBadge tone={status.tone}>{status.label}</StatusBadge>;
          },
        }),
        inviteCol.accessor("createdAt", {
          header: "Sent",
          enableSorting: false,
          cell: ({ row }) => formatDateTime(row.original.createdAt),
        }),
        inviteCol.accessor("expiresAt", {
          header: "Expires",
          enableSorting: false,
          cell: ({ row }) => (row.original.status === "pending" ? formatDateTime(row.original.expiresAt) : "—"),
        }),
        inviteCol.display({
          id: "actions",
          enableHiding: false,
          cell: ({ row }) =>
            row.original.status === "pending" ? (
              <div className="flex justify-end">
                <DataTableRowActions label={`Actions for the invitation to ${row.original.email}`}>
                  <DropdownMenuItem onClick={() => setRevoking(row.original)}>
                    <XCircleIcon />
                    Revoke invitation
                  </DropdownMenuItem>
                </DataTableRowActions>
              </div>
            ) : null,
        }),
      ]),
    [],
  );

  const suspending = statusChange?.to === "suspend";

  return (
    <Page>
      <PageHeader
        title="Administrators"
        description="Who can use Huzali Admin, and what each person may do. Access is by invitation only."
        actions={
          <Button onClick={() => setInviting(true)}>
            <UserPlusIcon data-icon="inline-start" />
            Invite administrator
          </Button>
        }
      />
      <DataTable
        label="Administrators"
        columns={adminColumns}
        data={admins.data}
        getRowId={(row) => row.id}
        isLoading={admins.isLoading}
        error={admins.error}
        onRetry={() => admins.refetch()}
        empty={{ title: "No administrators", description: "Invite the first administrator." }}
      />
      <PageSection title="Invitations" description="Pending invitations can be revoked until they're accepted.">
        <DataTable
          label="Administrator invitations"
          columns={invitationColumns}
          data={invitations.data}
          getRowId={(row) => row.id}
          isLoading={invitations.isLoading}
          error={invitations.error}
          onRetry={() => invitations.refetch()}
          empty={{ title: "No invitations yet" }}
        />
      </PageSection>

      <InviteAdminDialog open={inviting} onOpenChange={setInviting} />
      <EditPermissionsDialog admin={editing} onOpenChange={(open) => !open && setEditing(null)} />
      <ConfirmDialog
        open={statusChange !== null}
        onOpenChange={(open) => {
          if (!open) {
            setStatusChange(null);
            setReason("");
          }
        }}
        title={
          suspending ? `Suspend ${statusChange?.admin.displayName}?` : `Reactivate ${statusChange?.admin.displayName}?`
        }
        description={
          suspending
            ? "They lose access on their next request, even if they're signed in now. Their permissions are kept, so reactivating restores them."
            : "They regain access with the permissions they had before."
        }
        confirmLabel={suspending ? "Suspend administrator" : "Reactivate administrator"}
        pendingLabel={suspending ? "Suspending…" : "Reactivating…"}
        destructive={suspending}
        onConfirm={() => changeStatus.mutateAsync(statusChange!)}
      >
        <Field>
          <FieldLabel htmlFor="status-reason">Reason (optional)</FieldLabel>
          <Textarea
            id="status-reason"
            rows={2}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <FieldDescription>Kept in the audit log. Don&apos;t include personal details.</FieldDescription>
        </Field>
      </ConfirmDialog>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title="Revoke this invitation?"
        description={`The sign-up link sent to ${revoking?.email ?? "them"} will stop working. You can invite them again later.`}
        confirmLabel="Revoke invitation"
        pendingLabel="Revoking…"
        destructive
        onConfirm={() => revoke.mutateAsync(revoking!)}
      />
    </Page>
  );
}
