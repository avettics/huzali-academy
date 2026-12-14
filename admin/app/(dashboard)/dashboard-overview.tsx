"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowRightIcon, CheckCheckIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";

import { Page, PageHeader, Reference } from "@/components/shared/page";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { StatusBadge, type StatusTone } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminIdentity } from "@/hooks/use-admin-identity";
import { APPLICATION_STATUS } from "@/lib/academy/status";
import { attentionItems, type Overview } from "@/lib/dashboard/attention";
import { useOverview } from "@/lib/dashboard/queries";
import { formatCalendarDate, formatDateTime, formatMinorUnits } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ENQUIRY_KIND, ENQUIRY_STATUS } from "@/lib/website/status";

/*
 * The dashboard: headline figures, what needs attention, then the latest
 * applications, published intakes and open enquiries. Everything comes from
 * GET /v1/admin/overview (refreshed every minute); a part the administrator
 * has no permission for is left out entirely, never shown as zero.
 */
export function DashboardOverview() {
  const { data: identity } = useAdminIdentity();
  const overview = useOverview();
  const firstName = identity.displayName.trim().split(/\s+/)[0];

  return (
    <Page>
      <PageHeader title={`Welcome, ${firstName}`} description="Here’s what’s happening across Huzali." />
      <OverviewContent query={overview} />
    </Page>
  );
}

const WINDOW: Record<
  NonNullable<Overview["intakes"]>["published"][number]["window"],
  { label: string; tone: StatusTone }
> = {
  open: { label: "Taking applications", tone: "success" },
  not_yet_open: { label: "Opens soon", tone: "info" },
  ended: { label: "Dates passed", tone: "neutral" },
  no_dates: { label: "Dates not set", tone: "warning" },
};

/* Figures fill one row on wide screens. */
const FIGURE_COLUMNS: Record<number, string> = {
  1: "xl:grid-cols-2",
  2: "xl:grid-cols-2",
  3: "xl:grid-cols-3",
  4: "xl:grid-cols-4",
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function OverviewContent({ query }: { query: UseQueryResult<Overview> }) {
  if (query.isPending) return <OverviewSkeleton />;
  if (query.error || !query.data) {
    return (
      <ErrorState
        title="The summary couldn’t be loaded"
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
  if (!admissions && !payments && !intakes && !enrollments && !enquiries) {
    return (
      <EmptyState
        title="Nothing to summarise"
        description="Your access doesn’t include any of the areas shown here. Use the sidebar to get to your pages."
      />
    );
  }

  const received = payments?.lastThirtyDays ?? [];
  const figures = [
    admissions && (
      <Figure
        key="new"
        label="New applications"
        value={admissions.new}
        note={`${admissions.lastSevenDays} received in the last 7 days`}
        href="/admissions/applications"
      />
    ),
    admissions && (
      <Figure
        key="decision"
        label="Awaiting a decision"
        value={admissions.awaitingDecision}
        note={`${admissions.underReview} under review · ${admissions.waitlisted} waitlisted`}
        href="/admissions/applications"
      />
    ),
    enrollments && (
      <Figure
        key="students"
        label="Active students"
        value={enrollments.active}
        note={`${enrollments.pending} starting · ${enrollments.deferred} deferred`}
        href="/admissions/enrollments"
      />
    ),
    payments && (
      <Figure
        key="received"
        label="Received, last 30 days"
        value={
          received.length
            ? received.map((r) => formatMinorUnits(r.amountMinor, r.currency)).join(" + ")
            : formatMinorUnits(0)
        }
        note={plural(
          received.reduce((sum, r) => sum + r.payments, 0),
          "payment",
          "payments",
        )}
        href="/finance/payments"
      />
    ),
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      {figures.length > 0 && (
        <div className={cn("grid gap-4 sm:grid-cols-2", FIGURE_COLUMNS[figures.length])}>{figures}</div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {admissions && (
          <ListCard
            className="lg:col-span-2"
            title="Recent applications"
            description="The newest applications from the website."
            href="/admissions/applications"
            linkLabel="All applications"
            empty="No applications yet."
          >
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
          </ListCard>
        )}
        <NeedsAttention overview={overview} className={admissions ? undefined : "lg:col-span-3"} />
      </div>

      {(intakes || enquiries) && (
        <div className="grid gap-4 lg:grid-cols-3">
          {intakes && (
            <ListCard
              className={enquiries ? "lg:col-span-2" : "lg:col-span-3"}
              title="Published intakes"
              description={
                intakes.drafts > 0
                  ? `Soonest closing first. ${plural(intakes.drafts, "more intake", "more intakes")} in draft.`
                  : "Soonest closing first."
              }
              href="/academy/intakes"
              linkLabel="All intakes"
              empty="No intake is published, so the website isn’t taking applications."
            >
              {intakes.published.map((intake) => {
                const window = WINDOW[intake.window];
                return (
                  <ListRow
                    key={intake.id}
                    href={`/academy/intakes/${intake.id}`}
                    title={intake.name}
                    meta={
                      <>
                        {intake.opensOn && intake.closesOn
                          ? `${formatCalendarDate(intake.opensOn)} – ${formatCalendarDate(intake.closesOn)}`
                          : "Dates not set"}{" "}
                        · {plural(intake.applications, "application", "applications")}
                      </>
                    }
                    badge={<StatusBadge tone={window.tone}>{window.label}</StatusBadge>}
                  />
                );
              })}
            </ListCard>
          )}
          {enquiries && (
            <ListCard
              className={intakes ? undefined : "lg:col-span-3"}
              title="Open enquiries"
              description="Requests and messages still being handled."
              href="/website/enquiries"
              linkLabel="All enquiries"
              empty="No open enquiries."
            >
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
                        {enquiry.organisation ? ` · ${enquiry.organisation}` : ""} ·{" "}
                        {formatDateTime(enquiry.submittedAt)}
                      </>
                    }
                    badge={<StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
                  />
                );
              })}
            </ListCard>
          )}
        </div>
      )}
    </div>
  );
}

/* Everything waiting for someone, most urgent first; the same list as the header's bell. */
function NeedsAttention({ overview, className }: { overview: Overview; className?: string }) {
  const items = attentionItems(overview);
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Needs attention</CardTitle>
        <CardDescription>Updated every minute.</CardDescription>
      </CardHeader>
      <CardContent>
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
      </CardContent>
    </Card>
  );
}

/* A card listing a few records, with a link to the full list. */
function ListCard({
  title,
  description,
  href,
  linkLabel,
  empty,
  className,
  children,
}: {
  title: string;
  description: string;
  href: string;
  linkLabel: string;
  empty: string;
  className?: string;
  children: React.ReactNode[];
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={href} />}>
            {linkLabel}
            <ArrowRightIcon data-icon="inline-end" />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {children.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="flex flex-col divide-y">{children}</ul>
        )}
      </CardContent>
    </Card>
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

/* One headline figure; the whole card links to where it can be acted on. */
function Figure({ label, value, note, href }: { label: string; value: React.ReactNode; note: string; href: string }) {
  return (
    <Card className="relative transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/40">
      <CardHeader>
        <CardDescription>
          <Link href={href} className="after:absolute after:inset-0 focus-visible:outline-none">
            {label}
          </Link>
        </CardDescription>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardFooter className="text-sm text-muted-foreground">{note}</CardFooter>
    </Card>
  );
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading summary">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-xl lg:col-span-2" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  );
}
