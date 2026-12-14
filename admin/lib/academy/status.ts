import type { StatusTone } from "@/components/shared/status-badge";
import { humanize } from "@/lib/format";

/* Labels and badge tones for Academy record states. Text always carries the meaning; colour only supports it. */
export type StatusInfo = { label: string; tone: StatusTone };

export const RECORD_STATUS: Record<"active" | "archived", StatusInfo> = {
  active: { label: "Active", tone: "success" },
  archived: { label: "Archived", tone: "neutral" },
};

export const EDITION_STATUS: Record<"planned" | "active" | "completed" | "archived", StatusInfo> = {
  planned: { label: "Planned", tone: "info" },
  active: { label: "Active", tone: "success" },
  completed: { label: "Completed", tone: "neutral" },
  archived: { label: "Archived", tone: "neutral" },
};

export const INTAKE_STATUS: Record<"draft" | "published" | "suspended" | "closed" | "cancelled", StatusInfo> = {
  draft: { label: "Draft", tone: "neutral" },
  published: { label: "Published", tone: "success" },
  suspended: { label: "Suspended", tone: "warning" },
  closed: { label: "Closed", tone: "info" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const OFFERING_STATUS: Record<"open" | "closed", StatusInfo> = {
  open: { label: "Open", tone: "success" },
  closed: { label: "Closed", tone: "neutral" },
};

export const CLASS_STATUS: Record<"planned" | "active" | "completed" | "cancelled", StatusInfo> = {
  planned: { label: "Planned", tone: "info" },
  active: { label: "Running", tone: "success" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const FEE_STATUS: Record<"active" | "superseded" | "withdrawn", StatusInfo> = {
  active: { label: "Current", tone: "success" },
  superseded: { label: "Replaced", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

/*
 * Edition lifecycle, as the API enforces it (api/src/modules/academy/editions.ts).
 * Shown so only possible changes are offered; the API remains the authority.
 */
export const EDITION_TRANSITIONS: Record<keyof typeof EDITION_STATUS, readonly (keyof typeof EDITION_STATUS)[]> = {
  planned: ["active", "archived"],
  active: ["completed"],
  completed: ["archived"],
  archived: [],
};

/* Class lifecycle (api/src/modules/academy/classes.ts). */
export const CLASS_TRANSITIONS: Record<keyof typeof CLASS_STATUS, readonly ("active" | "completed" | "cancelled")[]> = {
  planned: ["active", "cancelled"],
  active: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

/* Online (Paystack) checkout attempts (api/src/modules/payments/online.ts). */
export const PAYMENT_ATTEMPT_STATUS: Record<
  "initializing" | "pending" | "unknown" | "succeeded" | "failed" | "abandoned" | "mismatch",
  StatusInfo
> = {
  initializing: { label: "Starting", tone: "info" },
  pending: { label: "In progress", tone: "info" },
  unknown: { label: "Being confirmed", tone: "warning" },
  succeeded: { label: "Paid", tone: "success" },
  failed: { label: "Failed", tone: "neutral" },
  abandoned: { label: "Not completed", tone: "neutral" },
  mismatch: { label: "Needs review", tone: "danger" },
};

export const PAYMENT_ISSUE_KIND: Record<
  | "amount_mismatch"
  | "currency_mismatch"
  | "mode_mismatch"
  | "duplicate_success"
  | "paid_after_close"
  | "provider_reversed",
  { label: string; description: string }
> = {
  amount_mismatch: {
    label: "Different amount",
    description: "Paystack reports a different amount from the fee owed. Not counted as paid.",
  },
  currency_mismatch: {
    label: "Different currency",
    description: "Paystack reports a different currency from the fee owed. Not counted as paid.",
  },
  mode_mismatch: {
    label: "Wrong Paystack mode",
    description: "A test payment reached the live system, or the reverse. Not counted as paid.",
  },
  duplicate_success: {
    label: "Paid twice",
    description: "A second payment arrived for a fee already paid. Kept on record, not allocated.",
  },
  paid_after_close: {
    label: "Paid after closing",
    description: "Paid after the application or intake closed. Recorded; decide what happens next.",
  },
  provider_reversed: {
    label: "Reversed by Paystack",
    description: "Paystack reports this payment as reversed.",
  },
};

/* Applications (api/src/modules/admissions/review.ts). */
export const APPLICATION_STATUS: Record<
  "submitted" | "under_review" | "waitlisted" | "accepted" | "rejected" | "withdrawn" | "lapsed",
  StatusInfo
> = {
  submitted: { label: "New", tone: "info" },
  under_review: { label: "Under review", tone: "brand" },
  waitlisted: { label: "Waitlisted", tone: "warning" },
  accepted: { label: "Accepted", tone: "success" },
  rejected: { label: "Rejected", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
  lapsed: { label: "Lapsed", tone: "neutral" },
};

/* The registration fee as staff see it in lists: a payment in progress or needing review outranks the fee. */
export const REGISTRATION_STATE: Record<
  "none" | "unpaid" | "processing" | "review" | "paid" | "waived" | "cancelled",
  StatusInfo
> = {
  none: { label: "No fee", tone: "neutral" },
  unpaid: { label: "Unpaid", tone: "warning" },
  processing: { label: "Being confirmed", tone: "info" },
  review: { label: "Needs review", tone: "danger" },
  paid: { label: "Paid", tone: "success" },
  waived: { label: "Waived", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/* Enrolments (api/src/modules/enrollment/enrollments.ts). */
export type EnrollmentStatusKey = "pending" | "active" | "deferred" | "withdrawn" | "completed";

export const ENROLLMENT_STATUS: Record<EnrollmentStatusKey, StatusInfo> = {
  pending: { label: "Pending", tone: "info" },
  active: { label: "Active", tone: "success" },
  deferred: { label: "Deferred", tone: "warning" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
  completed: { label: "Completed", tone: "brand" },
};

export const ENROLLMENT_TRANSITIONS: Record<EnrollmentStatusKey, readonly EnrollmentStatusKey[]> = {
  pending: ["active", "withdrawn"],
  active: ["deferred", "withdrawn", "completed"],
  deferred: ["active", "withdrawn"],
  withdrawn: [],
  completed: [],
};

/* Fee kinds (registration today; tuition when charged at acceptance). */
export const FEE_KIND: Record<"registration" | "tuition", string> = {
  registration: "Registration fee",
  tuition: "Tuition fee",
};

/* A fee charged to an application (api/src/modules/finance/obligations.ts). */
export const OBLIGATION_STATUS: Record<"outstanding" | "settled" | "waived" | "cancelled", StatusInfo> = {
  outstanding: { label: "Unpaid", tone: "warning" },
  settled: { label: "Paid", tone: "success" },
  waived: { label: "Waived", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/* How a payment was made, as Paystack reports the channel. */
const PAYMENT_CHANNEL: Record<string, string> = {
  card: "Card",
  mobile_money: "Mobile money",
  bank_transfer: "Bank transfer",
};

export function paymentChannelLabel(channel: string | null) {
  return channel ? (PAYMENT_CHANNEL[channel] ?? humanize(channel)) : "—";
}
