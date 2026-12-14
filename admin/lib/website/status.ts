import type { StatusInfo } from "@/lib/academy/status";

/* Enquiry labels and badge tones (api/src/modules/enquiries/admin.ts). */
export const ENQUIRY_STATUS: Record<"new" | "in_progress" | "closed", StatusInfo> = {
  new: { label: "New", tone: "info" },
  in_progress: { label: "In progress", tone: "brand" },
  closed: { label: "Closed", tone: "neutral" },
};

export const ENQUIRY_KIND: Record<"partnership" | "contact", string> = {
  partnership: "Partnership",
  contact: "Message",
};
