import type { paths } from "@/lib/api/client";

/* Support contribution types and formatting, safe for client components. */

export type SupportForm =
  paths["/v1/public/academy/support/form"]["get"]["responses"][200]["content"]["application/json"]["data"];
export type SupportState =
  paths["/v1/public/academy/support/contributions/{reference}"]["get"]["responses"][200]["content"]["application/json"]["data"]["status"];

/*
 * What the form shows while the API can't say: the API's own defaults.
 * Never enough to contribute with (no privacy notice version), so the form
 * asks the API again on submission.
 */
export const DEFAULT_SUPPORT_SETTINGS: SupportForm = {
  available: false,
  currency: "KES",
  minimumMinor: 500,
  maximumMinor: 15_000_000,
  presetAmountsMinor: [50_000, 100_000, 250_000, 500_000],
  privacyNotice: null,
};

/* "KES 1,000" from minor units; support amounts are whole shillings. */
export function formatShillings(amountMinor: number, currency = "KES") {
  const number = new Intl.NumberFormat("en-KE", {
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
  // A non-breaking space keeps the code and the amount on one line.
  return `${currency}\u00a0${number}`;
}
