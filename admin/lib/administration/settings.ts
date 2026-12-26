import type { ApiData } from "@/lib/api/types";

/*
 * How each operational setting is presented. The API owns the rules and
 * validates every value (api/src/modules/settings/catalogue.ts); this only
 * says how to show and edit it. A key the API adds before this file knows
 * it is listed read-only rather than hidden.
 */

export type SettingEntry = ApiData<"/v1/admin/settings", "get">[number];
export type SettingKey = SettingEntry["key"];

export type SettingEditor =
  | { kind: "text"; nullable: boolean; placeholder?: string; maxLength: number }
  | { kind: "url"; nullable: boolean; placeholder?: string }
  | { kind: "integer"; min: number; max: number; unit: string; nullable?: { label: string } }
  | { kind: "boolean"; on: string; off: string }
  | {
      kind: "choices";
      options: { value: string; label: string }[];
      /* When set, "none chosen" is stored as null and means this. */
      nullable?: { label: string };
    }
  | { kind: "rateLimit" }
  /* Kenyan shillings, stored in minor units (cents). */
  | { kind: "amount" }
  | { kind: "amounts"; max: number };

export type SettingInfo = { group: SettingGroup; label: string; description: string; editor: SettingEditor };

export const SETTING_GROUPS = [
  { id: "applications", title: "Applications", description: "What applicants agree to and how long they have to pay." },
  { id: "payments", title: "Payments", description: "Online checkout through Paystack." },
  {
    id: "support",
    title: "Support contributions",
    description: "The website's Support page. Independent of admissions; needs the privacy notice and Paystack.",
  },
  { id: "enrolment", title: "Enrolment", description: "Fees charged on acceptance and required before enrolment." },
  { id: "protection", title: "Abuse protection", description: "Limits per visitor on the public website." },
  { id: "data", title: "Data and access", description: "Retention of personal data and administrator invitations." },
] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number]["id"];

const rateLimit = (label: string, description: string): SettingInfo => ({
  group: "protection",
  label,
  description,
  editor: { kind: "rateLimit" },
});

export const SETTING_INFO: Record<SettingKey, SettingInfo> = {
  "applications.privacyNoticeVersion": {
    group: "applications",
    label: "Privacy notice version",
    description:
      "The version of the privacy notice applicants confirm they have read. Online applications stay closed until this and the notice address are set.",
    editor: { kind: "text", nullable: true, placeholder: "For example 2027-01", maxLength: 64 },
  },
  "applications.privacyNoticeUrl": {
    group: "applications",
    label: "Privacy notice address",
    description: "Where applicants read the notice: an https:// page the Academy publishes.",
    editor: { kind: "url", nullable: true, placeholder: "https://…" },
  },
  "applications.paymentWindowHours": {
    group: "applications",
    label: "Time to pay the registration fee",
    description:
      "After this, an unpaid application closes (never while a payment is still being confirmed). The applicant may apply again.",
    editor: { kind: "integer", min: 1, max: 720, unit: "hours" },
  },
  "payments.checkoutPaused": {
    group: "payments",
    label: "Online checkout",
    description:
      "Pause new checkouts during a Paystack problem. Intakes stay listed and applications stay open; payments already started still complete.",
    editor: { kind: "boolean", on: "Paused", off: "Available" },
  },
  "payments.checkoutChannels": {
    group: "payments",
    label: "Payment methods offered",
    description:
      "Methods shown at Paystack checkout. Choose only methods active on the Paystack account; choose none to offer everything the account has enabled.",
    editor: {
      kind: "choices",
      options: [
        { value: "card", label: "Card" },
        { value: "mobile_money", label: "Mobile money (M-Pesa)" },
        { value: "bank_transfer", label: "Bank transfer" },
      ],
      nullable: { label: "Everything enabled on the Paystack account" },
    },
  },
  "applications.chargeTuitionOnAcceptance": {
    group: "enrolment",
    label: "Charge tuition on acceptance",
    description: "Add the programme's tuition fee to an application when it is accepted.",
    editor: { kind: "boolean", on: "Yes", off: "No" },
  },
  "enrollments.requiredPaidFees": {
    group: "enrolment",
    label: "Fees to pay before enrolment",
    description: "Fees that must be paid (or waived) before an accepted applicant can be enrolled.",
    editor: {
      kind: "choices",
      options: [
        { value: "registration", label: "Registration fee" },
        { value: "tuition", label: "Tuition fee" },
      ],
    },
  },
  "rateLimits.applicationSubmissions": rateLimit(
    "Application submissions",
    "How many applications one visitor may send in the time window.",
  ),
  "rateLimits.paymentSubmissions": rateLimit(
    "Payment starts",
    "How many times one visitor may open checkout in the time window.",
  ),
  "rateLimits.applicationLookups": rateLimit(
    "Application lookups",
    "How many times one visitor may open or refresh their application in the time window.",
  ),
  "rateLimits.enquirySubmissions": rateLimit(
    "Enquiries",
    "How many partnership requests or contact messages one visitor may send in the time window.",
  ),
  "rateLimits.supportSubmissions": rateLimit(
    "Support contributions",
    "How many contributions one visitor may start in the time window.",
  ),
  "rateLimits.supportLookups": rateLimit(
    "Support status checks",
    "How many times one visitor may check a contribution's status in the time window.",
  ),
  "support.enabled": {
    group: "support",
    label: "Support page",
    description: "Show the Support button and take contributions on the website.",
    editor: { kind: "boolean", on: "Taking contributions", off: "Off" },
  },
  "support.minimumMinor": {
    group: "support",
    label: "Smallest contribution",
    description: "The least a contributor may give (at most KES 150,000 per contribution).",
    editor: { kind: "amount" },
  },
  "support.presetAmountsMinor": {
    group: "support",
    label: "Suggested amounts",
    description: "One-tap amounts on the Support page, separated by commas. Contributors can also enter their own.",
    editor: { kind: "amounts", max: 6 },
  },
  "support.message": {
    group: "support",
    label: "Support page message",
    description: "Optional words shown above the form. Leave empty for the standard introduction only.",
    editor: { kind: "text", nullable: true, maxLength: 1000 },
  },
  "dataRetention.closedApplicationMonths": {
    group: "data",
    label: "Keep closed applications' personal details",
    description:
      "Months after an application is rejected, withdrawn or closes unpaid before its personal details are removed. Not set: nothing is removed automatically.",
    editor: { kind: "integer", min: 1, max: 120, unit: "months", nullable: { label: "Keep until a policy is set" } },
  },
  "admins.invitationExpiryDays": {
    group: "data",
    label: "Administrator invitations expire after",
    description: "Days an invitation to the admin portal stays valid.",
    editor: { kind: "integer", min: 1, max: 30, unit: "days" },
  },
};

/* A value in words, for the read-only view. */
export function describeValue(key: SettingKey, value: unknown): string {
  const info = SETTING_INFO[key];
  if (!info) return JSON.stringify(value);
  const editor = info.editor;
  switch (editor.kind) {
    case "text":
    case "url":
      return typeof value === "string" && value ? value : "Not set";
    case "integer":
      return typeof value === "number" ? `${value} ${editor.unit}` : (editor.nullable?.label ?? "Not set");
    case "boolean":
      return value ? editor.on : editor.off;
    case "choices":
      if (!Array.isArray(value)) return editor.nullable?.label ?? "None";
      return value.length
        ? value.map((v) => editor.options.find((o) => o.value === v)?.label ?? String(v)).join(", ")
        : "None";
    case "amount":
      return typeof value === "number" ? formatKes(value) : "Not set";
    case "amounts":
      return Array.isArray(value) && value.length ? value.map((v) => formatKes(Number(v))).join(", ") : "None";
    case "rateLimit": {
      const limit = value as { limit?: number; windowMinutes?: number } | null;
      return limit ? `${limit.limit} per ${limit.windowMinutes} minutes` : "Not set";
    }
  }
}

/* Minor units as "KES 1,000" (cents shown only when present). */
export function formatKes(minor: number): string {
  const amount = minor / 100;
  return `KES ${amount.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
