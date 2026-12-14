import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";

/*
 * Normalises a phone number to E.164 (+254712345678). National numbers are
 * read in the given country (the intake location's), so "0712 345 678" in
 * KE becomes +254712345678; international numbers need "+" (or "00").
 * Only numbers valid as mobile or fixed-line are accepted. Returns null
 * otherwise.
 */
const ACCEPTED_TYPES = new Set(["MOBILE", "FIXED_LINE", "FIXED_LINE_OR_MOBILE"]);

export function normalisePhone(input: string, countryCode: string): string | null {
  const text = input.trim().replace(/^00/, "+");
  // Digits and common separators only: no extensions, letters or other text.
  if (text.length > 32 || !/^\+?[\d\s().-]+$/.test(text)) return null;
  const parsed = parsePhoneNumberFromString(text, countryCode.toUpperCase() as CountryCode);
  if (!parsed || !parsed.isValid()) return null;
  const type = parsed.getType();
  if (!type || !ACCEPTED_TYPES.has(type)) return null;
  return parsed.number;
}
