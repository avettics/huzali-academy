import { z } from "zod";

import { isValidTimeZone } from "@/shared/dates";
import { validationFailed } from "@/shared/errors";

/* Parses untrusted input. Errors list fields and messages, never the values. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw validationFailed("Some details are missing or invalid.", {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

export const id = z.uuid();
export const name = z.string().trim().min(1).max(120);
export const slug = z
  .string()
  .trim()
  .toLowerCase()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.");
export const timeZone = z.string().trim().refine(isValidTimeZone, "Unknown time zone.");
export const calendarDate = z.iso.date();
export const capacity = z.int().min(1).max(100_000);
export const longText = z.string().trim().max(2000);

/* Optional free text: blank becomes null. */
export const optionalText = longText.nullish().transform((value) => value || null);

export const email = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email())
  .transform((value) => value.toLowerCase());

/*
 * A person's full name as they write it: Unicode NFC, trimmed, internal
 * whitespace collapsed to single spaces. Any script; apostrophes, hyphens
 * and dots allowed. Must contain a letter and no control characters.
 * Never split into parts.
 */
export const fullName = z
  .string()
  .transform((value) => value.normalize("NFC").replace(/\s+/gu, " ").trim())
  .pipe(
    z
      .string()
      .min(2, "Enter your full name.")
      .max(200, "Use at most 200 characters.")
      .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value), "Remove unusual characters.")
      .refine((value) => /\p{L}/u.test(value), "Enter your full name."),
  );

/*
 * An ILIKE pattern matching `term` anywhere, with LIKE's own wildcards
 * (\\, %, _) escaped so they match literally.
 */
export function containsPattern(term: string) {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}
