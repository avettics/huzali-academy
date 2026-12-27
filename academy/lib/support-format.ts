import type { paths } from "@/lib/api/client";

/* Support contribution types and formatting, safe for client components. */

export type SupportForm =
  paths["/v1/public/academy/support/form"]["get"]["responses"][200]["content"]["application/json"]["data"];
export type SupportState =
  paths["/v1/public/academy/support/contributions/{reference}"]["get"]["responses"][200]["content"]["application/json"]["data"]["status"];

/* "KES 1,000" from minor units; support amounts are whole shillings. */
export function formatShillings(amountMinor: number, currency = "KES") {
  const number = new Intl.NumberFormat("en-KE", {
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
  // A non-breaking space keeps the code and the amount on one line.
  return `${currency}\u00a0${number}`;
}
