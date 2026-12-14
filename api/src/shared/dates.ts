/*
 * Calendar dates are "YYYY-MM-DD" strings in a named IANA time zone. They are
 * compared as strings, which is correct for this zero-padded format.
 */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$|^UTC$/.test(timeZone);
  } catch {
    return false;
  }
}

/* The calendar date at `instant` in `timeZone`. */
export function localDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/* True when `date` falls within [from, to], both inclusive. */
export function isWithinDates(date: string, from: string, to: string): boolean {
  return date >= from && date <= to;
}
