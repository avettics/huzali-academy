import { cacheLife } from "next/cache";

import { api, onlineFeaturesEnabled } from "@/lib/api/client";
import type { Loaded } from "@/lib/admissions";
import type { SupportForm } from "@/lib/support-format";

export type { SupportForm, SupportState } from "@/lib/support-format";

/*
 * Support contributions. Whether they are taken, the amounts and the
 * message are set in the admin's settings; the API decides every amount.
 */

/* The Support page's form settings, read per request. */
export async function getSupportForm(): Promise<Loaded<SupportForm>> {
  if (!onlineFeaturesEnabled) return { ok: false };
  try {
    const { data } = await api.GET("/v1/public/academy/support/form", {
      cache: "no-store",
    });
    return data ? { ok: true, data: data.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/*
 * Whether the header shows its Support button. Cached for about a minute
 * so the prerendered header stays static; any failure hides the button.
 */
export async function supportAvailable(): Promise<boolean> {
  "use cache";
  cacheLife("minutes");
  if (!onlineFeaturesEnabled) return false;
  try {
    const { data } = await api.GET("/v1/public/academy/support/form");
    return data?.data.available === true;
  } catch {
    return false;
  }
}
