import type { StatusTone } from "@/components/shared/status-badge";
import type { SupportStatus } from "@/lib/api/types";

/* How a contribution's status reads to staff. */
export const SUPPORT_STATUS: Record<SupportStatus, { label: string; tone: StatusTone }> = {
  initializing: { label: "Starting", tone: "neutral" },
  pending: { label: "Pending", tone: "info" },
  unknown: { label: "Being checked", tone: "warning" },
  succeeded: { label: "Received", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  abandoned: { label: "Not completed", tone: "neutral" },
  mismatch: { label: "Needs review", tone: "warning" },
};

export const REFUND_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  pending: { label: "Refund pending", tone: "info" },
  processing: { label: "Refund processing", tone: "info" },
  needs_attention: { label: "Refund needs attention", tone: "warning" },
  failed: { label: "Refund failed", tone: "danger" },
  processed: { label: "Refunded", tone: "neutral" },
};

export const CHANNEL: Record<string, string> = {
  card: "Card",
  mobile_money: "M-Pesa",
  bank_transfer: "Bank transfer",
};
