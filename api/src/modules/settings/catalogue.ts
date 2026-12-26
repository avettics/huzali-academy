import { z } from "zod";

/*
 * Every operational setting the admin dashboard can change: its value shape
 * and its default. A setting with no stored value uses the default. Defaults
 * that would be a policy decision for the Academy (a privacy notice version,
 * a retention period) are null, and the feature that needs them stays off
 * until an administrator sets them.
 */
const rateLimit = z.object({
  limit: z.int().min(1).max(10_000),
  windowMinutes: z
    .int()
    .min(1)
    .max(24 * 60),
});

/* The largest contribution accepted, in minor units (KES 150,000). */
export const SUPPORT_MAXIMUM_MINOR = 15_000_000;

export const SETTINGS = {
  /* Days an administrator invitation stays valid (Clerk allows 1–30). */
  "admins.invitationExpiryDays": {
    schema: z.int().min(1).max(30),
    default: 7,
  },
  /*
   * The privacy notice applicants accept. Public applications are refused
   * while this is null, because consent must name a notice.
   */
  "applications.privacyNoticeVersion": {
    schema: z.string().trim().min(1).max(64).nullable(),
    default: null,
  },
  /*
   * Where applicants read that notice (an https address the Academy
   * publishes). Applications also stay closed while this is null.
   */
  "applications.privacyNoticeUrl": {
    schema: z
      .url({ protocol: /^https$/, error: "Use an https:// address." })
      .max(500)
      .nullable(),
    default: null,
  },
  /*
   * Hours an applicant has to pay the registration fee after applying. An
   * unpaid application then lapses (kept on record, and the applicant may
   * apply again), but never while a payment is still being resolved.
   */
  "applications.paymentWindowHours": {
    schema: z
      .int()
      .min(1)
      .max(24 * 30),
    default: 24,
  },
  /*
   * Stops new online checkouts (for example during a Paystack incident).
   * Intakes stay listed and applications stay open; applicants see that
   * payment is temporarily unavailable. Payments already started still
   * complete and are verified as usual.
   */
  "payments.checkoutPaused": {
    schema: z.boolean(),
    default: false,
  },
  /*
   * Payment channels offered at Paystack checkout. Null: whatever is enabled
   * on the Paystack account. Set only channels the account has active.
   */
  "payments.checkoutChannels": {
    schema: z
      .array(z.enum(["card", "mobile_money", "bank_transfer"]))
      .min(1)
      .max(3)
      .nullable(),
    default: null,
  },
  /* Charge tuition when an application is accepted. */
  "applications.chargeTuitionOnAcceptance": {
    schema: z.boolean(),
    default: true,
  },
  /* Fees that must be fully paid (or waived) before enrolment. */
  "enrollments.requiredPaidFees": {
    schema: z.array(z.enum(["registration", "tuition"])).max(2),
    default: ["registration"] as ("registration" | "tuition")[],
  },
  "rateLimits.applicationSubmissions": {
    schema: rateLimit,
    default: { limit: 5, windowMinutes: 60 },
  },
  "rateLimits.paymentSubmissions": {
    schema: rateLimit,
    default: { limit: 10, windowMinutes: 60 },
  },
  "rateLimits.applicationLookups": {
    schema: rateLimit,
    default: { limit: 20, windowMinutes: 60 },
  },
  /* Partnership and contact messages from the website. */
  "rateLimits.enquirySubmissions": {
    schema: rateLimit,
    default: { limit: 5, windowMinutes: 60 },
  },
  /* Contributions started from the Support page. */
  "rateLimits.supportSubmissions": {
    schema: rateLimit,
    default: { limit: 10, windowMinutes: 60 },
  },
  /* Support page status checks after returning from checkout. */
  "rateLimits.supportLookups": {
    schema: rateLimit,
    default: { limit: 60, windowMinutes: 60 },
  },
  /*
   * Whether the website takes support contributions. Independent of
   * admissions. Contributions also need a privacy notice and Paystack.
   */
  "support.enabled": {
    schema: z.boolean(),
    default: false,
  },
  /* The smallest contribution accepted, in minor units (KES cents). */
  "support.minimumMinor": {
    schema: z.int().min(100).max(SUPPORT_MAXIMUM_MINOR),
    default: 500,
  },
  /* Amounts offered as one-tap choices on the Support page, in minor units. */
  "support.presetAmountsMinor": {
    schema: z.array(z.int().min(100).max(SUPPORT_MAXIMUM_MINOR)).max(6),
    default: [50_000, 100_000, 250_000, 500_000] as number[],
  },
  /* Optional message shown on the Support page above the form. */
  "support.message": {
    schema: z.string().trim().min(1).max(1000).nullable(),
    default: null as string | null,
  },
  /*
   * Months after a rejected or withdrawn application closes before its
   * personal details are redacted. Null: nothing is redacted automatically.
   */
  "dataRetention.closedApplicationMonths": {
    schema: z.int().min(1).max(120).nullable(),
    default: null,
  },
} as const satisfies Record<string, { schema: z.ZodType; default: unknown }>;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;

export function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTINGS, key);
}
