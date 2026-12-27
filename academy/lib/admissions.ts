import {
  api,
  onlineFeaturesEnabled,
  type components,
  type paths,
} from "@/lib/api/client";

/*
 * Admissions data from the Huzali API. The API decides which intakes are
 * public and whether each is open, upcoming, full or closed, so these are
 * read fresh on each request and never cached here. What the site shows is
 * information only: the API checks every submission itself.
 */

export type PublicIntake =
  paths["/v1/public/academy/intakes"]["get"]["responses"][200]["content"]["application/json"]["data"][number];
export type Availability = NonNullable<PublicIntake["availability"]>;
export type PublicProgramme = PublicIntake["programmes"][number];
export type ApplicationForm =
  | { available: true; privacyNotice: { version: string; url: string } }
  | { available: false; privacyNotice: null };
export type ApplicantView =
  paths["/v1/public/academy/applications/current"]["get"]["responses"][200]["content"]["application/json"]["data"];

/* An API without this field only returns intakes that are open. */
export function availabilityOf(intake: PublicIntake): Availability {
  return intake.availability ?? "open";
}

/* What to say in place of "Apply now". */
export function availabilityMessage(intake: PublicIntake) {
  switch (availabilityOf(intake)) {
    case "open":
      return null;
    case "upcoming":
      // Non-breaking spaces keep the date on one line.
      return `Applications open on ${formatDate(intake.applications.opensOn).replaceAll(" ", "\u00a0")}`;
    case "full":
      return "Applications full";
    case "closed":
      return "Applications closed";
  }
}

/* A failed load is never treated as "no intakes". */
export type Loaded<T> = { ok: true; data: T } | { ok: false };

/* Every intake the public may see: open first, then upcoming, full, closed. */
export async function getIntakes(): Promise<Loaded<PublicIntake[]>> {
  if (!onlineFeaturesEnabled) return { ok: false };
  try {
    const { data } = await api.GET("/v1/public/academy/intakes", {
      params: { query: { include: "all" } },
      cache: "no-store",
    });
    return data ? { ok: true, data: data.data } : { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function getIntake(
  slug: string,
): Promise<Loaded<PublicIntake | null>> {
  if (!onlineFeaturesEnabled) return { ok: false };
  try {
    const { data, response } = await api.GET(
      "/v1/public/academy/intakes/{slug}",
      {
        params: { path: { slug }, query: { include: "all" } },
        cache: "no-store",
      },
    );
    if (data) return { ok: true, data: data.data };
    return response.status === 404 ? { ok: true, data: null } : { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function getApplicationForm(): Promise<Loaded<ApplicationForm>> {
  if (!onlineFeaturesEnabled) return { ok: false };
  try {
    const { data } = await api.GET("/v1/public/academy/application-form", {
      cache: "no-store",
    });
    if (!data) return { ok: false };
    const form = data.data;
    return {
      ok: true,
      data: form.available
        ? { available: true, privacyNotice: form.privacyNotice }
        : { available: false, privacyNotice: null },
    };
  } catch {
    return { ok: false };
  }
}

/* "KES 9,999" from minor units, using the currency's own decimals. */
export function formatFee(fee: { amountMinor: number; currency: string }) {
  const digits =
    new Intl.NumberFormat("en-KE", {
      style: "currency",
      currency: fee.currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const amount = fee.amountMinor / 10 ** digits;
  const number = new Intl.NumberFormat("en-KE", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : digits,
    maximumFractionDigits: digits,
  }).format(amount);
  // A non-breaking space keeps the code and the amount on one line.
  return `${fee.currency}\u00a0${number}`;
}

/* "31 January 2027" for an ISO calendar date (no time zone shift). */
export function formatDate(isoDate: string) {
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

export type { components };
