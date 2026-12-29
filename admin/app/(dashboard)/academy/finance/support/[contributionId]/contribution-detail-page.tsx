"use client";

import { ChevronDownIcon, RefreshCwIcon } from "lucide-react";
import { useParams } from "next/navigation";

import { useBreadcrumbTrail } from "@/components/layout/breadcrumbs";
import { DetailFallback } from "@/components/shared/detail-fallback";
import { DetailList, Page, PageHeader } from "@/components/shared/page";
import { StaleNotice } from "@/components/shared/stale-notice";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { unwrap } from "@/lib/api/client";
import type { SupportDetail } from "@/lib/api/types";
import { formatDateTime, formatMinorUnits, humanize } from "@/lib/format";
import { useAdminMutation } from "@/lib/query/mutations";
import { RESOURCES } from "@/lib/query/keys";
import { useSupportContribution } from "@/lib/support/queries";
import { CHANNEL, REFUND_STATUS, SUPPORT_STATUS } from "@/lib/support/status";
import { useAdminContext } from "@/providers/admin-providers";

/*
 * One contribution: who gave, what Paystack confirmed, refunds, and its
 * history. Opening it is recorded in the audit log.
 */

const ACTION: Record<string, string> = {
  "support_contribution.started": "Checkout started on the website",
  "support_contribution.received": "Payment confirmed by Paystack",
  "support_contribution.mismatch": "Paystack reported a different amount, currency or mode",
  "support_contribution.checked": "Checked with Paystack",
  "support_contribution.dispute_reported": "Dispute reported by Paystack",
  "support_refund.recorded": "Refund recorded",
  "support_refund.status_changed": "Refund status changed",
};

export function ContributionDetailPage() {
  const { contributionId } = useParams<{ contributionId: string }>();
  const contribution = useSupportContribution(contributionId);
  useBreadcrumbTrail(contribution.data ? [{ title: contribution.data.contribution.reference }] : []);
  if (!contribution.data) {
    return (
      <DetailFallback
        query={contribution}
        notFoundTitle="Contribution not found"
        notFoundDescription="The link may be wrong."
      />
    );
  }
  return <ContributionView detail={contribution.data} query={contribution} />;
}

function ContributionView({
  detail,
  query,
}: {
  detail: SupportDetail;
  query: ReturnType<typeof useSupportContribution>;
}) {
  const { api } = useAdminContext();
  const { contribution: c, refunds, history } = detail;
  const status = SUPPORT_STATUS[c.status];
  const money = (minor: number) => formatMinorUnits(minor, c.currency);
  const check = useAdminMutation({
    mutationFn: () =>
      unwrap(
        api.POST("/v1/admin/support/contributions/{contributionId}/check", {
          params: { path: { contributionId: c.id } },
        }),
      ),
    invalidates: [RESOURCES.support],
    success: "Checked with Paystack.",
    failure: "Paystack couldn’t be reached. Try again.",
  });

  return (
    <Page>
      <PageHeader
        title={c.fullName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
            <span>
              {money(c.amountMinor)} · {formatDateTime(c.createdAt)}
              {c.mode === "test" ? " · Test mode" : ""}
            </span>
          </span>
        }
        actions={
          <Button variant="outline" disabled={check.isPending} onClick={() => check.mutate()}>
            <RefreshCwIcon data-icon="inline-start" className={check.isPending ? "animate-spin" : undefined} />
            Check with Paystack
          </Button>
        }
      />

      <StaleNotice query={query} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Payment</CardTitle>
            <CardDescription>As Paystack confirmed it.</CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList
              items={[
                { label: "Reference", value: <span className="font-mono">{c.reference}</span> },
                { label: "Amount", value: money(c.amountMinor) },
                { label: "Refunded", value: money(c.refundedMinor) },
                ...(c.pendingRefundMinor > 0
                  ? [{ label: "Refund in progress", value: `${money(c.pendingRefundMinor)} (not yet subtracted)` }]
                  : []),
                { label: "Counts for", value: <span className="font-semibold">{money(c.netMinor)}</span> },
                { label: "Method", value: c.channel ? (CHANNEL[c.channel] ?? c.channel) : null },
                { label: "Paid", value: c.paidAt ? formatDateTime(c.paidAt) : null },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Contributor</CardTitle>
            <CardDescription>As entered on the website.</CardDescription>
          </CardHeader>
          <CardContent>
            <DetailList
              items={[
                { label: "Name", value: c.fullName },
                {
                  label: "Email",
                  value: (
                    <a href={`mailto:${c.email}`} className="underline-offset-4 hover:underline">
                      {c.email}
                    </a>
                  ),
                },
                {
                  label: "Privacy notice",
                  value: `Version ${c.privacyNoticeVersion}, accepted ${formatDateTime(c.consentedAt)}`,
                },
              ]}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Refunds</CardTitle>
          <CardDescription>Made in Paystack and recorded here. Only processed refunds are subtracted.</CardDescription>
        </CardHeader>
        <CardContent>
          {refunds.length === 0 ? (
            <p className="text-sm text-muted-foreground">No refunds.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Recorded</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Paystack refund</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {refunds.map((r) => {
                  const s = REFUND_STATUS[r.status] ?? { label: humanize(r.status), tone: "neutral" as const };
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(r.createdAt)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatMinorUnits(r.amountMinor, r.currency)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{r.providerRefundId}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
          <CardDescription>What happened to this contribution, newest first.</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-3">
            {history.map((h) => (
              <li key={h.id} className="border-l-2 pl-3 text-sm">
                <p className="font-medium">{ACTION[h.action] ?? humanize(h.action)}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(h.occurredAt)} ·{" "}
                  {h.actorKind === "admin" ? h.actorEmail : h.actorKind === "public" ? "Contributor" : "System"}
                </p>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Verification detail={detail} />
    </Page>
  );
}

/*
 * The technical record behind the status: what Paystack reported and the
 * events it sent. Collapsed by default; useful when checking a query.
 */
function Verification({ detail }: { detail: SupportDetail }) {
  const { contribution: c, events } = detail;
  return (
    <Collapsible render={<Card />}>
      <CardHeader>
        <CollapsibleTrigger className="group flex w-full items-start justify-between gap-4 rounded-md text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <span className="flex flex-col gap-1">
            <CardTitle>Verification</CardTitle>
            <CardDescription>Paystack&apos;s record of this payment and the events it sent.</CardDescription>
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-data-panel-open:rotate-180"
          />
        </CollapsibleTrigger>
      </CardHeader>
      <CollapsibleContent>
        <CardContent className="flex flex-col gap-6">
          <DetailList
            items={[
              {
                label: "Paystack transaction",
                value: c.providerTransactionId ? <span className="font-mono">{c.providerTransactionId}</span> : null,
              },
              { label: "Paystack status", value: c.providerStatus },
              { label: "Mode", value: c.mode === "test" ? "Test" : "Live" },
              { label: "Last checked", value: c.lastCheckedAt ? formatDateTime(c.lastCheckedAt) : null },
            ]}
          />
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">No Paystack events received.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {events.map((e) => (
                <li key={e.id} className="border-l-2 pl-3 text-sm">
                  <p className="font-medium">Paystack event: {e.eventType}</p>
                  <p className="text-xs text-muted-foreground">
                    Received {formatDateTime(e.receivedAt)}
                    {e.processedAt ? "" : " · not processed yet"}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </CollapsibleContent>
    </Collapsible>
  );
}
