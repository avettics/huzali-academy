/*
 * Resource names: the cache prefix of every list and detail of a kind. A
 * mutation invalidates the resources it changes (see useAdminMutation), so
 * every view that could show them refreshes.
 */
export const RESOURCES = {
  locations: "locations",
  programmes: "programmes",
  editions: "editions",
  intakes: "intakes",
  applications: "applications",
  enrollments: "enrollments",
  classOptions: "class-options",
  administrators: "administrators",
  invitations: "admin-invitations",
  permissionCatalogue: "permission-catalogue",
  paymentAttempts: "payment-attempts",
  paymentIssues: "payment-issues",
  paymentRefunds: "payment-refunds",
  settings: "settings",
  audit: "audit",
  overview: "overview",
  enquiries: "enquiries",
  support: "support",
} as const;

export type Resource = (typeof RESOURCES)[keyof typeof RESOURCES];

/*
 * Query keys. Every key starts with ["admin", adminUserId], so cached data
 * is scoped to the administrator who fetched it and can be removed as a
 * whole when they sign out or another administrator signs in.
 *
 *   adminKeys(id).me()
 *   adminKeys(id).list("applications", { status: "submitted", page: 1 })
 *   adminKeys(id).detail("applications", applicationId)
 */
export function adminKeys(adminUserId: string) {
  const all = ["admin", adminUserId] as const;
  return {
    all,
    me: () => [...all, "me"] as const,
    resource: (resource: Resource) => [...all, resource] as const,
    list: (resource: Resource, params: Record<string, unknown> = {}) => [...all, resource, "list", params] as const,
    detail: (resource: Resource, id: string) => [...all, resource, "detail", id] as const,
  };
}
