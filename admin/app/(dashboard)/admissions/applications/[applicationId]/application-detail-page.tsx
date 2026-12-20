"use client";

import { InfoIcon, RefreshCwIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ApplicationDecisionDialog, DECISION_COPY } from "@/components/academy/application-decision-dialog";
import { EnrolDialog } from "@/components/academy/enrollment-dialogs";
import { AllocatePaymentDialog, ReopenPaymentDialog } from "@/components/academy/payment-dialogs";
import { useBreadcrumbTrail } from "@/components/layout/breadcrumbs";
import { DetailFallback } from "@/components/shared/detail-fallback";
import { useCan } from "@/components/shared/require-permission";
import { DetailList, Page, PageHeader, Reference } from "@/components/shared/page";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApplication, useApplicationPaymentAttempts, useApplicationRefunds } from "@/lib/academy/queries";
import {
  APPLICATION_STATUS,
  ENROLLMENT_STATUS,
  FEE_KIND,
  OBLIGATION_STATUS,
  PAYMENT_ATTEMPT_STATUS,
  PAYMENT_HOLD,
  PAYMENT_STATUS,
  paymentChannelLabel,
  REFUND_STATUS,
  REGISTRATION_STATE,
} from "@/lib/academy/status";
import { unwrap } from "@/lib/api/client";
import type { ApplicationDecision, ApplicationDetail, ApplicationPayment } from "@/lib/api/types";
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
  "application.payments_checked": "Refunds and disputes checked with Paystack",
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
      {canPayments && <RefundsAndDisputes applicationId={application.id} fees={balance.obligations} />}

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

/*
 * Refunds and disputes of this application's online payments, as Paystack
 * reports them. Refunds are made in the Paystack dashboard; staff can ask
 * Paystack again here but cannot start a refund.
 */
function RefundsAndDisputes({
  applicationId,
  fees,
}: {
  applicationId: string;
  fees: ApplicationDetail["balance"]["obligations"];
}) {
  const { api } = useAdminContext();
  const refunds = useApplicationRefunds(applicationId);
  const [reopening, setReopening] = useState(false);
  const [allocating, setAllocating] = useState<ApplicationPayment | null>(null);
  // Allocation is offered only for confirmed money no fee uses, with no refund
  // in progress, when the application owes a fee in the same currency (the
  // server checks all of it again, and disputes and open issues too).
  const canAllocate = (payment: ApplicationPayment) =>
    payment.status === "confirmed" &&
    payment.unallocatedMinor > 0 &&
    payment.pendingRefundMinor === 0 &&
    fees.some((fee) => fee.status === "outstanding" && fee.currency === payment.currency && fee.outstandingMinor > 0);
  const check = useAdminMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/v1/admin/academy/applications/{applicationId}/refunds/check", {
          params: { path: { applicationId } },
        }),
      ),
    invalidates: [RESOURCES.paymentRefunds, RESOURCES.paymentIssues, RESOURCES.applications],
    success: (result) =>
      result.payments === 0
        ? "There are no online payments to check."
        : `Checked with Paystack: ${result.refunds === 1 ? "1 refund" : `${result.refunds} refunds`} found.`,
  });
  const data = refunds.data;
  const empty = data && data.payments.length === 0 && data.refunds.length === 0 && data.disputes.length === 0;
  const hold = data ? PAYMENT_HOLD[data.hold.state] : null;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Payments, refunds and disputes</CardTitle>
          <CardDescription>
            Refunds are made in Paystack and recorded here automatically. A completed refund is taken from the payment’s
            unallocated money first, then from the fees it paid, which become owed again; money is never moved to
            another fee. The application itself is never changed automatically.
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={check.isPending}
          onClick={() =>
            check.mutate(undefined, {
              onError: (error) => toast.error(error.message || "Paystack couldn’t be reached. Try again."),
            })
          }
        >
          <RefreshCwIcon data-icon="inline-start" />
          Check with Paystack
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {refunds.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading refunds…</p>
        ) : refunds.error ? (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-destructive">Refunds couldn’t be loaded.</span>
            <Button variant="outline" size="sm" onClick={() => refunds.refetch()}>
              Try again
            </Button>
          </div>
        ) : empty ? (
          <p className="text-sm text-muted-foreground">No payments, refunds or disputes.</p>
        ) : (
          <>
            {hold && (
              <Alert>
                <InfoIcon />
                <AlertTitle>{hold.label}</AlertTitle>
                <AlertDescription>
                  {data!.hold.state === "reopened" && data!.hold.paymentDueAt
                    ? `The applicant may pay what is owed until ${formatDateTime(data!.hold.paymentDueAt)}.`
                    : data!.hold.state === "admissions"
                      ? "Payment is closed and the application won’t lapse until admissions decide. If they agree the applicant may continue, reopen payment."
                      : "Resolve the refund issue under Finance → Payments to decide what happens next."}
                  {data!.hold.state === "admissions" && (
                    <div className="mt-2">
                      <Button variant="outline" size="sm" onClick={() => setReopening(true)}>
                        Reopen payment
                      </Button>
                    </div>
                  )}
                </AlertDescription>
              </Alert>
            )}
            {data!.payments.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Payment</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Refunded</TableHead>
                    <TableHead className="text-right">Still counts</TableHead>
                    <TableHead className="text-right">On fees</TableHead>
                    <TableHead className="text-right">Unallocated</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data!.payments.map((payment) => {
                    const status = PAYMENT_STATUS[payment.status];
                    const money = (minor: number) => formatMinorUnits(minor, payment.currency);
                    return (
                      <TableRow key={payment.id}>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            {payment.reference ? <Reference>{payment.reference}</Reference> : "—"}
                            <span className="text-xs text-muted-foreground">
                              {humanize(payment.method)} · {formatDateTime(payment.receivedAt ?? payment.createdAt)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          {/* The payment's status, then whether it is reconciled. */}
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                            {payment.openIssues === 0 && payment.pendingRefundMinor > 0 ? (
                              <StatusBadge tone="info">Refund in progress</StatusBadge>
                            ) : payment.openIssues === 0 ? (
                              <StatusBadge tone="success">Reconciled</StatusBadge>
                            ) : (
                              <StatusBadge tone="warning">
                                {payment.openIssues === 1 ? "1 open issue" : `${payment.openIssues} open issues`}
                              </StatusBadge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(payment.amountMinor)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          <div className="flex flex-col items-end gap-0.5">
                            {money(payment.refundedMinor)}
                            {payment.pendingRefundMinor > 0 && (
                              <span className="text-xs text-muted-foreground">
                                {money(payment.pendingRefundMinor)} pending
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-medium">
                          {money(payment.remainingMinor)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(payment.allocatedMinor)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(payment.unallocatedMinor)}</TableCell>
                        <TableCell className="text-right">
                          {canAllocate(payment) && (
                            <Button variant="outline" size="sm" onClick={() => setAllocating(payment)}>
                              Allocate
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            {data!.refunds.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Recorded</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Paystack refund</TableHead>
                    <TableHead>Applied</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data!.refunds.map((refund) => {
                    const status = REFUND_STATUS[refund.status];
                    return (
                      <TableRow key={refund.id}>
                        <TableCell className="whitespace-nowrap">{formatDateTime(refund.createdAt)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatMinorUnits(refund.amountMinor, refund.currency)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                        </TableCell>
                        <TableCell>
                          <Reference>{refund.providerRefundId}</Reference>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {refund.appliedAt
                            ? formatDateTime(refund.appliedAt)
                            : refund.status === "processed"
                              ? "Not applied: see Payments → Issues"
                              : "When completed"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
            {data!.disputes.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Opened</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Respond by</TableHead>
                    <TableHead>Outcome</TableHead>
                    <TableHead>Paystack dispute</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data!.disputes.map((dispute) => (
                    <TableRow key={dispute.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(dispute.createdAt)}</TableCell>
                      <TableCell>
                        <StatusBadge tone={dispute.resolvedAt ? "neutral" : "warning"}>
                          {humanize(dispute.status)}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {dispute.resolvedAt ? "—" : dispute.dueAt ? formatDateTime(dispute.dueAt) : "Not given"}
                      </TableCell>
                      <TableCell>{dispute.resolution ? humanize(dispute.resolution) : "Open"}</TableCell>
                      <TableCell>
                        <Reference>{dispute.providerDisputeId}</Reference>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )}
      </CardContent>
      <ReopenPaymentDialog applicationId={applicationId} open={reopening} onOpenChange={setReopening} />
      <AllocatePaymentDialog payment={allocating} fees={fees} onOpenChange={(open) => !open && setAllocating(null)} />
    </Card>
  );
}
