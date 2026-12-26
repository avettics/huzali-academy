import type { paths } from "@/lib/api/client";

/* Support contribution types and formatting, safe for client components. */

export type SupportForm =
  paths["/v1/public/academy/support/form"]["get"]["responses"][200]["content"]["application/json"]["data"];
export type SupportState =
  paths["/v1/public/academy/support/contributions/{reference}"]["get"]["responses"][200]["content"]["application/json"]["data"]["status"];

/* "KSh 1,000" from minor units; support amounts are whole shillings. */
export function formatShillings(amountMinor: number, currency = "KES") {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}
