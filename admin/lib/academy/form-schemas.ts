import { z } from "zod";

/*
 * Form-side checks mirroring the API's rules, so most mistakes are caught
 * before a request is sent. The API validates again and is authoritative;
 * its field messages are shown on the same fields.
 */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const requiredName = (max = 120, what = "a name") =>
  z.string().trim().min(1, `Enter ${what}.`).max(max, `Use ${max} characters or fewer.`);

export const slugField = z
  .string()
  .trim()
  .min(1, "Enter a slug.")
  .max(80, "Use 80 characters or fewer.")
  .regex(SLUG_PATTERN, "Use lowercase letters, numbers and single hyphens, for example eastleigh-centre.");

export const optionalText = (max = 2000) => z.string().trim().max(max, `Use ${max} characters or fewer.`);

/* Empty means "not set"; otherwise a whole number from 1 to 100,000. */
export const optionalCapacity = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 100_000), {
    message: "Enter a whole number from 1 to 100,000, or leave it empty for no limit.",
  });

/* Empty means "not set"; otherwise a real calendar date (YYYY-MM-DD, as a date input gives). */
export const optionalDate = z
  .string()
  .refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))), {
    message: "Enter a valid date.",
  });

export const blankToNull = (value: string) => (value.trim() === "" ? null : value.trim());
export const capacityValue = (value: string) => (value.trim() === "" ? null : Number(value));

/* Every IANA time zone the browser knows, for time-zone pickers. */
export function timeZoneOptions(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
}
