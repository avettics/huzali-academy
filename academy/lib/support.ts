import { api, onlineFeaturesEnabled } from "@/lib/api/client";
import type { Loaded } from "@/lib/admissions";
import type { SupportForm } from "@/lib/support-format";

export type { SupportForm, SupportState } from "@/lib/support-format";

/*
 * Support contributions. Whether they are taken is an admin setting; the
 * API decides every amount. The Support page and its buttons never depend
 * on this: only the contribution form does.
 */

/* The Support page's form settings, read per request. */
export async function getSupportForm(): Promise<Loaded<SupportForm>> {
  if (!onlineFeaturesEnabled) return { ok: false };
  try {
    const { data } = await api.GET("/v1/public/academy/support/form", {
      cache: "no-store",
      // A slow API must not hold the page: the panel then shows its fallback.
      signal: AbortSignal.timeout(5000),
    });
    return data ? { ok: true, data: data.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}
