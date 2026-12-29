import type { ApiData } from "@/lib/api/types";

export type Overview = ApiData<"/v1/admin/overview", "get">;

export type AttentionItem = {
  key: string;
  count: number;
  /* Plural and singular wording, e.g. "new applications" / "new application". */
  label: string;
  one: string;
  href: string;
  urgent?: boolean;
};

/*
 * What is waiting for someone, from the overview: shared by the dashboard's
 * "Needs attention" card and the header's notification bell. Only parts the
 * administrator may see appear, and only items with something waiting.
 */
export function attentionItems(overview: Overview | undefined): AttentionItem[] {
  if (!overview) return [];
  const { admissions, payments, enrollments, enquiries, intakes } = overview;
  const items: (AttentionItem | null)[] = [
    payments && {
      key: "payment-issues",
      count: payments.openIssues,
      label: "payments need attention",
      one: "payment needs attention",
      href: "/academy/finance/payments",
      urgent: true,
    },
    admissions && {
      key: "new-applications",
      count: admissions.new,
      label: "new applications",
      one: "new application",
      href: "/academy/admissions",
    },
    // Enrolling happens on the application's page, so only for those who may open it.
    enrollments &&
      admissions && {
        key: "awaiting-enrolment",
        count: enrollments.awaitingEnrolment,
        label: "accepted applicants to enrol",
        one: "accepted applicant to enrol",
        href: "/academy/admissions",
      },
    enquiries && {
      key: "partnership-requests",
      count: enquiries.newPartnership,
      label: "new partnership requests",
      one: "new partnership request",
      href: "/academy/enquiries",
    },
    enquiries && {
      key: "messages",
      count: enquiries.newContact,
      label: "new messages",
      one: "new message",
      href: "/academy/enquiries",
    },
    intakes && {
      key: "undated-intakes",
      count: intakes.published.filter((intake) => intake.window === "no_dates").length,
      label: "published intakes without dates",
      one: "published intake without dates",
      href: "/academy/intakes",
    },
  ];
  return items.filter((item): item is AttentionItem => item !== null && item.count > 0);
}
