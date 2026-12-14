import type { paths } from "@/lib/api/schema";

/* The signed-in administrator, as returned by GET /v1/admin/me. */
export type AdminIdentity = paths["/v1/admin/me"]["get"]["responses"][200]["content"]["application/json"]["data"];

/* The backend's namespaced permission catalogue (academy.*, platform.*). */
export type Permission = AdminIdentity["permissions"][number];

/*
 * Presentation only: decides what to show. Every protected operation is
 * authorised again by the API, which is the final authority.
 */
export function hasPermission(
  identity: Pick<AdminIdentity, "permissions"> | null | undefined,
  required: Permission | readonly Permission[] | undefined,
): boolean {
  if (!identity) return false;
  if (required === undefined) return true;
  const list = typeof required === "string" ? [required] : required;
  return list.some((p) => identity.permissions.includes(p));
}
