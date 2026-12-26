/*
 * The permission catalogue. Administrators are granted these by name in the
 * admin_permissions table, so access changes need no code change.
 *
 * Names are `<namespace>.<resource>.<action>`:
 *   academy.*   Huzali Academy operations
 *   platform.*  administration shared by every Huzali business
 * Beauty World permissions (beauty.*) are added with its modules, and a
 * finance.* namespace only if money handling becomes cross-business.
 */
export const PERMISSION_CATALOGUE = {
  "academy.locations.manage": "Create, edit and archive training locations.",
  "academy.programmes.manage": "Create, edit and archive programmes and their curriculum.",
  "academy.editions.manage": "Create and edit Academy editions.",
  "academy.intakes.manage": "Configure intakes, programme offerings, capacities and classes.",
  "academy.intakes.publish": "Publish, suspend, close and cancel intakes.",
  "academy.fees.manage": "Set and withdraw registration and tuition fees; waive unpaid fees.",
  "academy.applications.read": "View applications and applicants' personal details.",
  "academy.applications.review": "Review applications and record admission decisions.",
  "academy.payments.manage":
    "View balances and online payments, re-check payments with Paystack, resolve payment issues, reverse payments.",
  "academy.enrollments.manage": "Enrol accepted applicants and manage enrolments and classes.",
  "platform.enquiries.manage":
    "Read and follow up partnership and contact enquiries from the website.",
  "platform.settings.manage": "Change operational settings.",
  "platform.support.manage":
    "View support contributions and contributors' details, and check them with Paystack.",
  "platform.audit.read": "Read the audit log.",
  "platform.users.manage":
    "Invite administrators, change their permissions, suspend and reactivate them.",
} as const;

export type Permission = keyof typeof PERMISSION_CATALOGUE;

export const PERMISSIONS = Object.keys(PERMISSION_CATALOGUE) as [Permission, ...Permission[]];

export function isPermission(value: string): value is Permission {
  return Object.hasOwn(PERMISSION_CATALOGUE, value);
}
