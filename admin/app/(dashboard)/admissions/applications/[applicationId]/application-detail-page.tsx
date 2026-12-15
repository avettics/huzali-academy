"use client";

import { InfoIcon, RefreshCwIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ApplicationDecisionDialog, DECISION_COPY } from "@/components/academy/application-decision-dialog";
import { EnrolDialog } from "@/components/academy/enrollment-dialogs";
import { useBreadcrumbTrail } from "@/components/layout/breadcrumbs";
import { DetailFallback } from "@/components/shared/detail-fallback";
import { useCan } from "@/components/shared/require-permission";
import { DetailList, Page, PageHeader, Reference } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApplication, useApplicationPaymentAttempts } from "@/lib/academy/queries";
import {
  APPLICATION_STATUS,
  ENROLLMENT_STATUS,
  FEE_KIND,
  OBLIGATION_STATUS,
  PAYMENT_ATTEMPT_STATUS,
  paymentChannelLabel,
  REGISTRATION_STATE,
} from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { ApplicationDecision, ApplicationDetail } from "@/lib/api/types";
import { formatDateTime, formatMinorUnits, formatPhone, humanize } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

/*
 * One application: who applied, for what, what they have paid, what has
 * happened so far, and the decisions open to staff. Opening it is recorded
 * in the audit log (it shows personal details).
 */

const HISTORY: Record<string, string> = {
  "application.submitted": "Applied on the website",
  "application.under_review": "Review started",
  "application.waitlisted": "Waitlisted",
  "application.accepted": "Accepted",
  "application.rejected": "Rejected",
  "application.withdrawn": "Withdrawn",
  "application.lapsed": "Lapsed: registration fee not paid in time",
  "application.redacted": "Personal details removed (data retention)",
};

export function ApplicationDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const application = useApplication(applicationId);
  useBreadcrumbTrail(application.data ? [{ title: application.data.application.reference }] : []);

  if (!application.data)
    return (
      <DetailFallback
        query={application}
        notFoundTitle="Application not found"
        notFoundDescription="The link may be wrong."
      />
    );
  return <ApplicationView detail={application.data} />;
}

function ApplicationView({ detail }: { detail: ApplicationDetail }) {
  const { application, offering, balance, history, sharedPhone, personMatch, registrationFee } = detail;
  const canReview = useCan("academy.applications.review");
  const canPayments = useCan("academy.payments.manage");
  const canEnrol = useCan("academy.enrollments.manage");
  const [deciding, setDeciding] = useState<ApplicationDecision | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const { enrollment } = detail;
  const enrollable = canEnrol && application.status === "accepted" && enrollment === null;
  const status = APPLICATION_STATUS[application.status];
  const decisions = canReview ? detail.decisions : [];
  const redacted = application.redactedAt !== null;
  // Acceptance needs the registration fee paid or waived; the API enforces this too.
  const feeUnconfirmed = registrationFee !== null && ["unpaid", "processing", "review"].includes(registrationFee.state);
  const acceptBlocked = decisions.includes("accept") && feeUnconfirmed;

  return (
    <Page>
      <PageHeader
        title={application.fullName ?? "Applicant details removed"}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Reference>{application.reference}</Reference>
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            <span>
              {offering.programme} · {offering.intake.name}
            </span>
          </span>
        }
        actions={
          <>
            {enrollable && <Button onClick={() => setEnrolling(true)}>Enrol</Button>}
            {decisions.map((decision) => (
              <Button
                key={decision}
                variant={decision === "accept" ? "default" : decision === "reject" ? "destructive" : "outline"}
                onClick={() => setDeciding(decision)}
                disabled={decision === "accept" && acceptBlocked}
              >
                {DECISION_COPY[decision].label}
              </Button>
            ))}
          </>
        }
      />

      {sharedPhone.length > 0 && (
        <Alert>
          <UsersIcon />
          <AlertTitle>Same phone number as another application for this programme</AlertTitle>
          <AlertDescription>
            <p>
              Families often share a phone, so this can be fine. Records are never merged.{" "}
              {sharedPhone.map((other, index) => (
                <span key={other.id}>
                  {index > 0 && ", "}
                  <Link href={`/admissions/applications/${other.id}`} className="underline underline-offset-4">
                    {other.reference}
                  </Link>
                </span>
              ))}
            </p>
          </AlertDescription>
        </Alert>
      )}
      {acceptBlocked && (
        <Alert>
          <InfoIcon />
          <AlertTitle>Registration fee not confirmed</AlertTitle>
          <AlertDescription>
            {registrationFee?.state === "processing"
              ? "A payment is still being confirmed. You can review this application now and accept it once the payment is confirmed."
              : registrationFee?.state === "review"
                ? "A payment needs checking before it counts. Resolve it under Payments, then accept."
                : "You can review this application, but it can be accepted only once the registration fee is paid or waived."}
          </AlertDescription>
        </Alert>
      )}
      {personMatch && detail.decisions.includes("accept") && (
        <Alert>
          <InfoIcon />
          <AlertTitle>{personMatch.fullName} has the same email address</AlertTitle>
          <AlertDescription>
            When accepting, you’ll choose whether this is the same person or someone else.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Applicant</CardTitle>
            <CardDescription>
              {redacted
                ? `Personal details were removed on ${formatDateTime(application.redactedAt)}.`
                : "As entered on the application form."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList
              items={[
                { label: "Full name", value: application.fullName },
                {
                  label: "Email",
                  value: application.email ? (
                    <a href={`mailto:${application.email}`} className="underline-offset-4 hover:underline">
                      {application.email}
                    </a>
                  ) : null,
                },
                {
                  label: "Phone",
                  value: application.phone ? (
                    <a href={`tel:${application.phone}`} className="underline-offset-4 hover:underline">
                      {formatPhone(application.phone)}
                    </a>
                  ) : null,
                },
                { label: "Applied", value: formatDateTime(application.submittedAt) },
                {
                  label: "Privacy notice",
                  value: `Version ${application.privacyNoticeVersion}, accepted ${formatDateTime(application.consentedAt)}`,
                },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Applied for</CardTitle>
            <CardDescription>The programme and intake on the application.</CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList
              items={[
                { label: "Programme", value: offering.programme },
                {
                  label: "Intake",
                  value: (
                    <Link
                      href={`/academy/intakes/${offering.intake.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {offering.intake.name}
                    </Link>
                  ),
                },
                { label: "Edition", value: offering.edition },
                { label: "Location", value: offering.location },
                { label: "Status", value: <StatusBadge tone={status.tone}>{status.label}</StatusBadge> },
                { label: "Decided", value: application.decidedAt ? formatDateTime(application.decidedAt) : null },
                {
                  label: "Enrolment",
                  value: enrollment ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={ENROLLMENT_STATUS[enrollment.status].tone}>
                        {ENROLLMENT_STATUS[enrollment.status].label}
                      </StatusBadge>
                      <span>{enrollment.className ?? "No class yet"}</span>
                      {canEnrol && (
                        <Link href="/admissions/enrollments" className="underline underline-offset-4">
                          Manage
                        </Link>
                      )}
                    </span>
                  ) : application.status === "accepted" ? (
                    "Not enrolled yet"
                  ) : null,
                },
              ]}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Fees</CardTitle>
          <CardDescription>
            {registrationFee
              ? `Registration fee: ${REGISTRATION_STATE[registrationFee.state].label.toLowerCase()}.`
              : "No fees have been charged."}{" "}
            Payments are recorded only when Paystack confirms them.
          </CardDescription>
        </CardHeader>
        {balance.obligations.length > 0 && (
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fee</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {balance.obligations.map((fee) => {
                  const feeStatus = OBLIGATION_STATUS[fee.status];
                  return (
                    <TableRow key={fee.id}>
                      <TableCell>{FEE_KIND[fee.kind]}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMinorUnits(fee.amountMinor, fee.currency)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMinorUnits(fee.paidMinor, fee.currency)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMinorUnits(fee.outstandingMinor, fee.currency)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge tone={feeStatus.tone}>{feeStatus.label}</StatusBadge>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        )}
      </Card>

      {canPayments && <OnlinePayments applicationId={application.id} />}

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
          <CardDescription>Everything that has happened to this application, oldest first.</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-4">
            {history.map((event) => {
              const reason = typeof event.data.reason === "string" ? event.data.reason : null;
              const by =
                event.actorKind === "admin"
                  ? (event.actorEmail ?? "An administrator")
                  : event.actorKind === "public"
                    ? "Applicant"
                    : "System";
              return (
                <li key={event.id} className="flex flex-col gap-0.5 border-l-2 border-border pl-4 text-sm">
                  <span className="font-medium">{HISTORY[event.action] ?? humanize(event.action)}</span>
                  <span className="text-muted-foreground">
                    {formatDateTime(event.occurredAt)} · {by}
                  </span>
                  {reason && <span className="text-muted-foreground">Note: {reason}</span>}
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>

      <EnrolDialog
        open={enrolling}
        onOpenChange={setEnrolling}
        applicationId={application.id}
        offeringId={detail.offeringId}
        reference={application.reference}
      />
      <ApplicationDecisionDialog
        detail={detail}
        decision={deciding}
        onOpenChange={(open) => !open && setDeciding(null)}
      />
    </Page>
  );
}

/* Paystack checkouts for this application. Staff can ask Paystack again, never mark anything paid. */
function OnlinePayments({ applicationId }: { applicationId: string }) {
  const { api } = useAdminContext();
  const attempts = useApplicationPaymentAttempts(applicationId);
  const recheck = useAdminMutation({
    mutationFn: (attemptId: string) =>
      unwrap(
        api.POST("/v1/admin/academy/payment-attempts/{attemptId}/check", {
          params: { path: { attemptId } },
        }),
      ),
    invalidates: [RESOURCES.paymentAttempts, RESOURCES.paymentIssues, RESOURCES.applications],
    success: (result) => `${PAYMENT_ATTEMPT_STATUS[result.status].label} according to Paystack.`,
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Online payments</CardTitle>
        <CardDescription>
          Paystack checkouts the applicant started. All payments are in{" "}
          <Link href="/finance/payments" className="underline underline-offset-4">
            Finance → Payments
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent>
        {attempts.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading payments…</p>
        ) : attempts.error ? (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-destructive">Payments couldn’t be loaded.</span>
            <Button variant="outline" size="sm" onClick={() => attempts.refetch()}>
              Try again
            </Button>
          </div>
        ) : !attempts.data?.length ? (
          <p className="text-sm text-muted-foreground">No online payments yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Started</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Paystack reference</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {attempts.data.map((attempt) => {
                const attemptStatus = PAYMENT_ATTEMPT_STATUS[attempt.status];
                return (
                  <TableRow key={attempt.id}>
                    <TableCell className="whitespace-nowrap">{formatDateTime(attempt.createdAt)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMinorUnits(attempt.amountMinor, attempt.currency)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={attemptStatus.tone}>{attemptStatus.label}</StatusBadge>
                    </TableCell>
                    <TableCell>{paymentChannelLabel(attempt.channel)}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        <Reference>{attempt.reference}</Reference>
                        {attempt.mode === "test" && <StatusBadge tone="neutral">Test</StatusBadge>}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      {attempt.status !== "succeeded" && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={recheck.isPending}
                          onClick={() =>
                            recheck.mutate(attempt.id, {
                              onError: (error) =>
                                toast.error(error.message || "Paystack couldn’t be reached. Try again."),
                            })
                          }
                        >
                          <RefreshCwIcon data-icon="inline-start" />
                          Re-check with Paystack
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
