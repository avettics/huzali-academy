"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowRightIcon, CheckCheckIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";

import { Page, PageHeader, Reference } from "@/components/shared/page";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAdminIdentity } from "@/hooks/use-admin-identity";
import { APPLICATION_STATUS } from "@/lib/academy/status";
import { AUDIT_ACTOR, describeAction } from "@/lib/administration/audit";
import { attentionItems, type Overview } from "@/lib/dashboard/attention";
import { useOverview, useRecentActivity } from "@/lib/dashboard/queries";
import { formatCalendarDate, formatDateTime, formatMinorUnits, humanize } from "@/lib/format";
import { hasPermission } from "@/lib/permissions/permissions";
import { cn } from "@/lib/utils";
import { ENQUIRY_KIND, ENQUIRY_STATUS } from "@/lib/website/status";

/*
 * The dashboard, in order of what needs acting on: key figures, what needs
 * attention, admissions, finance, intakes and capacity, enrolment,
 * enquiries, then recent activity. Everything is real data from
 * GET /v1/admin/overview (and the audit log), refreshed every minute; a part
 * the administrator has no permission for is left out entirely, never shown
 * as zero. Money is always per currency, never added across currencies.
 */
export function DashboardOverview() {
  const { data: identity } = useAdminIdentity();
  const overview = useOverview();
  const firstName = identity.displayName.trim().split(/\s+/)[0];
  const canReadAudit = hasPermission(identity, "platform.audit.read");

  return (
    <Page>
      <PageHeader title={`Welcome, ${firstName}`} description="Here’s what’s happening across Huzali." />
      <OverviewContent query={overview} canReadAudit={canReadAudit} />
    </Page>
  );
}

type Payments = NonNullable<Overview["payments"]>;
type Intake = NonNullable<Overview["intakes"]>["published"][number];

const WINDOW: Record<Intake["window"], { label: string; tone: StatusTone }> = {
  open: { label: "Taking applications", tone: "success" },
  not_yet_open: { label: "Opens soon", tone: "info" },
  ended: { label: "Dates passed", tone: "neutral" },
  no_dates: { label: "Dates not set", tone: "warning" },
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function OverviewContent({ query, canReadAudit }: { query: UseQueryResult<Overview>; canReadAudit: boolean }) {
  if (query.isPending) return <OverviewSkeleton />;
  if (query.error || !query.data) {
    return (
      <ErrorState
        title="The summary couldn’t be loaded"
        error={query.error}
        action={
          <Button variant="outline" onClick={() => query.refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  const overview = query.data;
  const { admissions, payments, intakes, enrollments, enquiries } = overview;
  if (!admissions && !payments && !intakes && !enrollments && !enquiries && !canReadAudit) {
    return (
      <EmptyState
        title="Nothing to summarise"
        description="Your access doesn’t include any of the areas shown here. Use the sidebar to get to your pages."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <KeyFigures overview={overview} />
      <Pair
        narrow={<NeedsAttention overview={overview} />}
        wide={admissions && <AdmissionsSection admissions={admissions} />}
      />
      <Pair
        wideFirst
        wide={payments && <FinanceSection payments={payments} />}
        narrow={intakes && <IntakesSection intakes={intakes} />}
      />
      <Pair
        narrow={enrollments && <EnrollmentSection enrollments={enrollments} />}
        wide={enquiries && <EnquiriesSection enquiries={enquiries} />}
      />
      {canReadAudit && <RecentActivity />}
    </div>
  );
}

/*
 * Two sections side by side on wide screens, one third and two thirds. A
 * section the administrator can't see is left out and its partner takes the
 * full width, so no gaps open up. On narrow screens they simply stack, in the
 * order of the dashboard's hierarchy.
 */
function Pair({
  narrow,
  wide,
  wideFirst = false,
}: {
  narrow: React.ReactNode;
  wide: React.ReactNode;
  wideFirst?: boolean;
}) {
  if (!narrow || !wide) return narrow || wide || null;
  const parts = [
    <div key="narrow" className="grid">
      {narrow}
    </div>,
    <div key="wide" className="grid lg:col-span-2">
      {wide}
    </div>,
  ];
  return <div className="grid gap-4 lg:grid-cols-3">{wideFirst ? parts.reverse() : parts}</div>;
}

/* ------------------------------------------------------------------ */
/* Key figures: one compact strip, each figure linking to its page.     */

function KeyFigures({ overview }: { overview: Overview }) {
  const { admissions, payments, enrollments } = overview;
  const figures: { key: string; label: string; value: React.ReactNode; note: string; href: string }[] = [];
  if (admissions) {
    figures.push(
      {
        key: "new",
        label: "New applications",
        value: admissions.new,
        note: `${admissions.lastSevenDays} in the last 7 days`,
        href: "/admissions/applications",
      },
      {
        key: "decision",
        label: "Awaiting a decision",
        value: admissions.awaitingDecision,
        note: `${admissions.underReview} under review · ${admissions.waitlisted} waitlisted`,
        href: "/admissions/applications",
      },
    );
  }
  if (enrollments) {
    figures.push({
      key: "students",
      label: "Active students",
      value: enrollments.active,
      note: `${enrollments.pending} starting · ${enrollments.deferred} deferred`,
      href: "/admissions/enrollments",
    });
  }
  if (payments) {
    figures.push(
      {
        key: "net",
        label: "Net received, 30 days",
        value: <Amounts rows={payments.cashLastThirtyDays.map((r) => [r.currency, r.netMinor])} />,
        note: "Received less refunds",
        href: "/finance/payments",
      },
      {
        key: "owed",
        label: "Registration fees owed",
        value: <Amounts rows={payments.outstandingRegistration.map((r) => [r.currency, r.amountMinor])} />,
        note: plural(
          payments.outstandingRegistration.reduce((sum, r) => sum + r.fees, 0),
          "fee unpaid",
          "fees unpaid",
        ),
        href: "/finance/payments",
      },
    );
  }
  if (figures.length === 0) return null;
  return (
    <Card className="py-0">
      <dl className="grid grid-cols-1 divide-y sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] lg:divide-x">
        {figures.map((figure) => (
          <div
            key={figure.key}
            className="relative flex flex-col gap-1 px-5 py-4 transition-colors focus-within:bg-muted/40 hover:bg-muted/40"
          >
            <dt className="text-sm text-muted-foreground">
              <Link href={figure.href} className="after:absolute after:inset-0 focus-visible:outline-none">
                {figure.label}
              </Link>
            </dt>
            <dd className="text-2xl font-semibold tabular-nums">{figure.value}</dd>
            <dd className="text-xs text-muted-foreground">{figure.note}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/* One amount per currency, each on its own line; zero when there is none. */
function Amounts({ rows }: { rows: [currency: string, minor: number][] }) {
  if (rows.length === 0) return <>{formatMinorUnits(0)}</>;
  return (
    <span className="flex flex-col">
      {rows.map(([currency, minor]) => (
        <span key={currency}>{formatMinorUnits(minor, currency)}</span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Sections                                                             */

/* Everything waiting for someone, most urgent first; the same list as the header's bell. */
function NeedsAttention({ overview }: { overview: Overview }) {
  const items = attentionItems(overview);
  return (
    <Section title="Needs attention" description="Updated every minute.">
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCheckIcon className="size-4" aria-hidden="true" />
          You’re all caught up.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                className="flex items-center gap-3 rounded-md px-2 py-2 text-sm transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span
                  className={cn(
                    "min-w-7 rounded-md px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums",
                    item.urgent ? "bg-destructive/10 text-destructive" : "bg-muted text-foreground",
                  )}
                >
                  {item.count}
                </span>
                <span className="flex-1">{item.count === 1 ? item.one : item.label}</span>
                <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function AdmissionsSection({ admissions }: { admissions: NonNullable<Overview["admissions"]> }) {
  return (
    <Section
      title="Admissions"
      description="Where applications stand, and the newest ones."
      link={{ href: "/admissions/applications", label: "All applications" }}
    >
      <Counts
        items={[
          ["New", admissions.new],
          ["Under review", admissions.underReview],
          ["Waitlisted", admissions.waitlisted],
          ["Accepted", admissions.accepted],
        ]}
      />
      <List empty="No applications yet.">
        {admissions.recent.map((application) => {
          const status = APPLICATION_STATUS[application.status];
          return (
            <ListRow
              key={application.id}
              href={`/admissions/applications/${application.id}`}
              title={application.fullName ?? "Details removed"}
              meta={
                <>
                  <Reference>{application.reference}</Reference>
                  {application.programme} · {formatDateTime(application.submittedAt)}
                </>
              }
              badge={<StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
            />
          );
        })}
      </List>
    </Section>
  );
}

function FinanceSection({ payments }: { payments: Payments }) {
  const rows = [
    ...new Set([
      ...payments.cashLastThirtyDays.map((r) => r.currency),
      ...payments.outstandingRegistration.map((r) => r.currency),
    ]),
  ]
    .sort()
    .map((currency) => {
      const cash = payments.cashLastThirtyDays.find((r) => r.currency === currency);
      const owed = payments.outstandingRegistration.find((r) => r.currency === currency);
      return {
        currency,
        figures: [
          {
            label: "Received",
            minor: cash?.receivedMinor ?? 0,
            note: plural(cash?.payments ?? 0, "payment", "payments"),
          },
          {
            label: "Refunded",
            minor: cash?.refundedMinor ?? 0,
            note: plural(cash?.refunds ?? 0, "refund", "refunds"),
          },
          { label: "Net", minor: cash?.netMinor ?? 0, strong: true },
          { label: "Fees owed", minor: owed?.amountMinor ?? 0, note: plural(owed?.fees ?? 0, "fee", "fees") },
        ] as { label: string; minor: number; note?: string; strong?: boolean }[],
      };
    });
  return (
    <Section
      title="Finance"
      description="Last 30 days, per currency. Refunds count when the provider processes them."
      link={{ href: "/finance/payments", label: "Payments" }}
    >
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments, refunds or unpaid fees yet.</p>
      ) : (
        <>
          {/* Phones: one block per currency, label beside amount. */}
          <div className="flex flex-col gap-4 sm:hidden">
            {rows.map(({ currency, figures }) => (
              <div key={currency} className="flex flex-col gap-1 text-sm">
                <p className="font-medium">{currency}</p>
                <dl className="flex flex-col divide-y">
                  {figures.map((figure) => (
                    <div key={figure.label} className="flex items-baseline justify-between gap-3 py-2 last:pb-0">
                      <dt className="text-muted-foreground">
                        {figure.label}
                        {figure.note && <span className="ml-1.5 text-xs">({figure.note})</span>}
                      </dt>
                      <dd className={cn("tabular-nums", figure.strong && "font-semibold")}>
                        {formatMinorUnits(figure.minor, currency)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          {/* Wider screens: a compact table, one row per currency. */}
          <div className="-mx-2 hidden overflow-x-auto sm:block">
            <Table aria-label="Money by currency">
              <TableHeader>
                <TableRow>
                  <TableHead>Currency</TableHead>
                  {rows[0].figures.map((figure) => (
                    <TableHead key={figure.label} className="text-right">
                      {figure.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ currency, figures }) => (
                  <TableRow key={currency}>
                    <TableCell className="font-medium">{currency}</TableCell>
                    {figures.map((figure) => (
                      <MoneyCell
                        key={figure.label}
                        currency={currency}
                        minor={figure.minor}
                        note={figure.note}
                        strong={figure.strong}
                      />
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
      <p className="text-sm text-muted-foreground">
        {plural(payments.inProgress, "payment", "payments")} being confirmed ·{" "}
        {plural(payments.openIssues, "payment issue", "payment issues")} open
      </p>
    </Section>
  );
}

function MoneyCell({
  minor,
  currency,
  note,
  strong,
}: {
  minor: number;
  currency: string;
  note?: string;
  strong?: boolean;
}) {
  return (
    <TableCell className="text-right whitespace-nowrap tabular-nums">
      <span className={strong ? "font-semibold" : undefined}>{formatMinorUnits(minor, currency)}</span>
      {note && <span className="block text-xs text-muted-foreground">{note}</span>}
    </TableCell>
  );
}

function IntakesSection({ intakes }: { intakes: NonNullable<Overview["intakes"]> }) {
  return (
    <Section
      title="Intakes and places"
      description={
        intakes.drafts > 0
          ? `Published, soonest closing first. ${plural(intakes.drafts, "more", "more")} in draft.`
          : "Published, soonest closing first."
      }
      link={{ href: "/academy/intakes", label: "Intakes" }}
    >
      <List empty="No intake is published, so the website isn’t taking applications.">
        {intakes.published.map((intake) => {
          const window = WINDOW[intake.window];
          return (
            <ListRow
              key={intake.id}
              href={`/academy/intakes/${intake.id}`}
              title={intake.name}
              meta={
                <>
                  <span>
                    {intake.opensOn && intake.closesOn
                      ? `${formatCalendarDate(intake.opensOn)} – ${formatCalendarDate(intake.closesOn)}`
                      : "Dates not set"}
                  </span>
                  <span>{plural(intake.applications, "application", "applications")}</span>
                  <span>{places(intake)}</span>
                </>
              }
              badge={<StatusBadge tone={window.tone}>{window.label}</StatusBadge>}
            />
          );
        })}
      </List>
    </Section>
  );
}

/* "12 of 20 places taken (8 left)", "Full (20 of 20)" or "3 places taken, no limit". */
function places(intake: Intake) {
  if (intake.capacity === null) return `${plural(intake.placesTaken, "place", "places")} taken, no limit`;
  const left = Math.max(0, intake.capacity - intake.placesTaken);
  return left === 0
    ? `Full (${intake.placesTaken} of ${intake.capacity})`
    : `${intake.placesTaken} of ${intake.capacity} places taken (${left} left)`;
}

function EnrollmentSection({ enrollments }: { enrollments: NonNullable<Overview["enrollments"]> }) {
  return (
    <Section
      title="Enrolment"
      description="Students by enrolment state."
      link={{ href: "/admissions/enrollments", label: "Enrolments" }}
    >
      <dl className="flex flex-col divide-y text-sm">
        {(
          [
            ["Active", enrollments.active],
            ["Starting", enrollments.pending],
            ["Deferred", enrollments.deferred],
            ["Accepted, not yet enrolled", enrollments.awaitingEnrolment],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function EnquiriesSection({ enquiries }: { enquiries: NonNullable<Overview["enquiries"]> }) {
  return (
    <Section
      title="Enquiries"
      description="Requests and messages still being handled."
      link={{ href: "/website/enquiries", label: "All enquiries" }}
    >
      <Counts
        items={[
          ["New partnership requests", enquiries.newPartnership],
          ["New messages", enquiries.newContact],
        ]}
      />
      <List empty="No open enquiries.">
        {enquiries.recent.map((enquiry) => {
          const status = ENQUIRY_STATUS[enquiry.status];
          return (
            <ListRow
              key={enquiry.id}
              href={`/website/enquiries/${enquiry.id}`}
              title={enquiry.fullName}
              meta={
                <>
                  {ENQUIRY_KIND[enquiry.kind]}
                  {enquiry.organisation ? ` · ${enquiry.organisation}` : ""} · {formatDateTime(enquiry.submittedAt)}
                </>
              }
              badge={<StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
            />
          );
        })}
      </List>
    </Section>
  );
}

function RecentActivity() {
  const activity = useRecentActivity(true);
  return (
    <Section
      title="Recent activity"
      description="The latest changes, from the audit log."
      link={{ href: "/administration/audit", label: "Audit log" }}
    >
      {activity.isPending ? (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading recent activity">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : activity.error ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          Recent activity couldn’t be loaded.
          <Button variant="outline" size="sm" onClick={() => activity.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <List empty="Nothing recorded yet.">
          {activity.data.events.map((event) => (
            <li
              key={event.id}
              className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm font-medium">{describeAction(event.action)}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {humanize(event.entityType)} ·{" "}
                  {event.actorKind === "admin" ? (event.actorEmail ?? "Administrator") : AUDIT_ACTOR[event.actorKind]}
                </span>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatDateTime(event.occurredAt)}
              </span>
            </li>
          ))}
        </List>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                      */

function Section({
  title,
  description,
  link,
  className,
  children,
}: {
  title: string;
  description: string;
  link?: { href: string; label: string };
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        {link && (
          <CardAction>
            <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={link.href} />}>
              {link.label}
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

/* A row of small labelled counts. */
function Counts({ items }: { items: readonly (readonly [string, number])[] }) {
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="flex items-baseline gap-1.5">
          <dd className="font-semibold tabular-nums">{value}</dd>
          <dt className="text-muted-foreground">{label}</dt>
        </div>
      ))}
    </dl>
  );
}

function List({ empty, children }: { empty: string; children: React.ReactNode[] }) {
  return children.length === 0 ? (
    <p className="text-sm text-muted-foreground">{empty}</p>
  ) : (
    <ul className="flex flex-col divide-y">{children}</ul>
  );
}

function ListRow({
  href,
  title,
  meta,
  badge,
}: {
  href: string;
  title: string;
  meta: React.ReactNode;
  badge: React.ReactNode;
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Link href={href} className="truncate text-sm font-medium underline-offset-4 hover:underline">
          {title}
        </Link>
        <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">{meta}</span>
      </div>
      {badge}
    </li>
  );
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading summary">
      <Skeleton className="h-24 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-56 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    </div>
  );
}
