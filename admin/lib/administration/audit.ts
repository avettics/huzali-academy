import type { ApiData } from "@/lib/api/types";
import { humanize } from "@/lib/format";

/* Wording for audit entries, shared by the audit log and the dashboard. */

export type AuditEvent = ApiData<"/v1/admin/audit", "get">["events"][number];

export const AUDIT_ACTOR: Record<AuditEvent["actorKind"], string> = {
  admin: "Administrator",
  public: "Applicant (website)",
  system: "System",
};

/* "payment.received" → "Payment received"; "intake.status_changed" → "Intake status changed". */
export function describeAction(action: string) {
  const text = humanize(action.replace(/\./g, " "));
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}
