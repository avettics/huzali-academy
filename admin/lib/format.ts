/*
 * Display formats shared by every table and detail page. The Academy works
 * in Africa/Nairobi; calendar dates (YYYY-MM-DD) are shown as written, never
 * shifted through a time zone.
 */
export const DISPLAY_TIME_ZONE = "Africa/Nairobi";
const LOCALE = "en-KE";

/* "9999.00" + "KES" -> "KSh 9,999.00" (Huzali's written form). Amounts arrive from the API as decimal strings. */
export function formatMoney(amount: string | number, currency = "KES"): string {
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value)) return String(amount);
  const number = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  if (currency === "KES") return `KSh ${number}`;
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(value)
    .replace(/\u00a0/g, " ");
}

/* "2026-12-14" -> "14 Dec 2026" (a calendar date: no time-zone conversion). */
export function formatCalendarDate(date: string | null | undefined): string {
  if (!date) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const [, y, m, d] = match.map(Number);
  return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/* An instant, in Nairobi time: "20 Dec 2026, 12:00". */
export function formatDateTime(value: string | Date | null | undefined, timeZone = DISPLAY_TIME_ZONE): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(LOCALE, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(date);
}

/* "+254712345678" -> "+254 712 345 678"; other numbers unchanged. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "—";
  const kenya = /^\+254(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return kenya ? `+254 ${kenya[1]} ${kenya[2]} ${kenya[3]}` : phone;
}

/* "submitted" / "under_review" -> "Submitted" / "Under review". */
export function humanize(value: string): string {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* Minor units (as stored) -> display: 999900 KES -> "KSh 9,999.00". Uses the currency's own decimal places. */
export function formatMinorUnits(amountMinor: number, currency = "KES"): string {
  const digits =
    new Intl.NumberFormat(LOCALE, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return formatMoney(amountMinor / 10 ** digits, currency);
}

/* "3rd Edition — Eastleigh" -> "3rd-edition-eastleigh": the API's slug format (a-z, 0-9, single hyphens). */
export function slugify(text: string, maxLength = 80): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}
