import { api, onlineFeaturesEnabled } from "@/lib/api/client";
import type { Loaded } from "@/lib/admissions";
import type { SupportForm } from "@/lib/support-format";

export type { SupportForm, SupportState } from "@/lib/support-format";

/*
 * Support contributions. Whether they are taken is an admin setting; the
 * API decides every amount. The Support page, its buttons and its form
 * always show: the API refuses a contribution while they are off.
 */

/* The Support page's form settings, read per request. */
export async function getSupportForm(): Promise<Loaded<SupportForm>> {
  if (!onlineFeaturesEnabled) return { ok: false };
  try {
    const { data } = await api.GET("/v1/public/academy/support/form", {
      cache: "no-store",
      // A slow API must not hold the form: it then shows the default amounts.
      signal: AbortSignal.timeout(5000),
    });
    return data ? { ok: true, data: data.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}
