import type { paths } from "./schema";

/*
 * The `data` an endpoint returns on success, taken from the generated
 * OpenAPI types, so pages never restate the API's shapes by hand:
 *
 *   type Location = ApiData<"/v1/admin/academy/locations", "get">[number];
 */
type JsonData<R> = R extends { content: { "application/json": { data: infer D } } } ? D : never;
type SuccessData<Op> = Op extends { responses: infer R }
  ? R extends { 200: infer Ok }
    ? JsonData<Ok>
    : R extends { 201: infer Created }
      ? JsonData<Created>
      : never
  : never;

export type ApiData<P extends keyof paths, M extends keyof paths[P]> = SuccessData<paths[P][M]>;

export type Location = ApiData<"/v1/admin/academy/locations", "get">[number];
export type Programme = ApiData<"/v1/admin/academy/programmes", "get">[number];
export type ProgrammeDetail = ApiData<"/v1/admin/academy/programmes/{programmeId}", "get">;
export type CurriculumModule = ProgrammeDetail["modules"][number];
export type Edition = ApiData<"/v1/admin/academy/editions", "get">[number];
export type IntakeListItem = ApiData<"/v1/admin/academy/intakes", "get">[number];
export type IntakeDetail = ApiData<"/v1/admin/academy/intakes/{intakeId}", "get">;
export type Intake = IntakeDetail["intake"];
export type IntakeStatus = Intake["status"];
export type Offering = IntakeDetail["offerings"][number];
export type TrainingClass = Offering["classes"][number];
export type Fee = IntakeDetail["fees"][number];
export type AdminUser = ApiData<"/v1/admin/users", "get">[number];
export type AdminInvitation = ApiData<"/v1/admin/invitations", "get">[number];
export type PermissionInfo = ApiData<"/v1/admin/permissions", "get">[number];
export type PaymentAttempt = ApiData<"/v1/admin/academy/payment-attempts", "get">[number];
export type PaymentIssue = ApiData<"/v1/admin/academy/payment-issues", "get">[number];
export type ApplicationRefunds = ApiData<"/v1/admin/academy/applications/{applicationId}/refunds", "get">;
export type PaymentRefund = ApplicationRefunds["refunds"][number];
export type PaymentDispute = ApplicationRefunds["disputes"][number];
export type ApplicationPayment = ApplicationRefunds["payments"][number];
export type PaymentIssueOutcome = PaymentIssue["outcomes"][number];
export type ApplicationListItem = ApiData<"/v1/admin/academy/applications", "get">[number];
export type ApplicationStatus = ApplicationListItem["status"];
export type ApplicationDetail = ApiData<"/v1/admin/academy/applications/{applicationId}", "get">;
export type ApplicationDecision = ApplicationDetail["decisions"][number];
export type EnquiryListItem = ApiData<"/v1/admin/enquiries", "get">[number];
export type EnquiryKind = EnquiryListItem["kind"];
export type EnquiryStatus = EnquiryListItem["status"];
export type EnquiryDetail = ApiData<"/v1/admin/enquiries/{enquiryId}", "get">;
export type EnrollmentListItem = ApiData<"/v1/admin/academy/enrollments", "get">[number];
export type ClassOption = ApiData<"/v1/admin/academy/offerings/{offeringId}/class-options", "get">[number];

export type SupportSummary = ApiData<"/v1/admin/support/summary", "get">;
export type SupportListItem = ApiData<"/v1/admin/support/contributions", "get">[number];
export type SupportStatus = SupportListItem["status"];
export type SupportDetail = ApiData<"/v1/admin/support/contributions/{contributionId}", "get">;
