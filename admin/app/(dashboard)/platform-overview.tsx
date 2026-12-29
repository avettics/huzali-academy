"use client";

import { ArrowRightIcon, GraduationCapIcon, SparklesIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";

import type { StatFigure } from "@/components/dashboard/stat-card";
import { Page, PageHeader } from "@/components/shared/page";
import { StaleNotice } from "@/components/shared/stale-notice";
import { ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminIdentity } from "@/hooks/use-admin-identity";
import { useOverview } from "@/lib/dashboard/queries";
import { hasPermission } from "@/lib/permissions/permissions";
import { cn } from "@/lib/utils";

import { academyFigures, NeedsAttention, RecentActivity } from "./academy/academy-overview";

/*
 * The platform overview: one card per Huzali business, then what needs
 * attention and recent activity. The Academy card shows the Academy
 * overview's key figures (GET /v1/admin/overview, already limited to what
 * this administrator may see); Beauty has no data yet, so its card only
 * lists what is planned. Nothing here is a placeholder number.
 */
export function PlatformOverview() {
  const { data: identity } = useAdminIdentity();
  const overview = useOverview();
  const firstName = identity.displayName.trim().split(/\s+/)[0];
  const canReadAudit = hasPermission(identity, "platform.audit.read");
  const data = overview.data;

  return (
    <Page>
      <PageHeader title={`Welcome, ${firstName}`} description="Here’s what’s happening across Huzali." />

      <StaleNotice query={overview} />
      <section aria-label="Businesses" className="grid gap-4 lg:grid-cols-2">
        <AcademyCard query={overview} />
        <BeautyCard />
      </section>

      {data ? (
        <div className={cn("grid gap-4", canReadAudit && "lg:grid-cols-3")}>
          <div className="grid">
            <NeedsAttention overview={data} />
          </div>
          {canReadAudit && (
            <div className="grid lg:col-span-2">
              <RecentActivity />
            </div>
          )}
        </div>
      ) : (
        canReadAudit && !overview.isPending && <RecentActivity />
      )}
    </Page>
  );
}

function BusinessHeader({
  icon: Icon,
  title,
  description,
  badge,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  badge: React.ReactNode;
}) {
  return (
    <CardHeader>
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/8 text-primary">
          <Icon className="size-4.5" aria-hidden="true" />
        </span>
        <div className="flex flex-col gap-0.5">
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </div>
      <CardAction>{badge}</CardAction>
    </CardHeader>
  );
}

function AcademyCard({ query }: { query: ReturnType<typeof useOverview> }) {
  const data = query.data;
  const figures = data ? academyFigures(data) : [];

  return (
    <Card>
      <BusinessHeader
        icon={GraduationCapIcon}
        title="Huzali Academy"
        description="Admissions and finance"
        badge={<Badge variant="outline">Live</Badge>}
      />
      <CardContent className="flex-1">
        {query.isPending ? (
          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            aria-busy="true"
            aria-label="Loading the Academy figures"
          >
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-20 rounded-xl" />
            ))}
          </div>
        ) : !data ? (
          <ErrorState
            title="Figures couldn’t load"
            error={query.error}
            action={
              <Button variant="outline" onClick={() => query.refetch()}>
                Try again
              </Button>
            }
          />
        ) : figures.length === 0 ? (
          <p className="text-sm text-muted-foreground">No Academy figures in your access.</p>
        ) : (
          <FigureGrid figures={figures.slice(0, 4)} />
        )}
      </CardContent>
      <CardFooter className="border-t">
        <Link href="/academy" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "ml-auto")}>
          Academy overview
          <ArrowRightIcon data-icon="inline-end" />
        </Link>
      </CardFooter>
    </Card>
  );
}

/* Up to four key figures in a 2×2 grid, each opening its page. */
function FigureGrid({ figures }: { figures: StatFigure[] }) {
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {figures.map((figure) => (
        <div
          key={figure.key}
          className="relative flex flex-col gap-1 rounded-xl border bg-muted/30 px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-muted/60"
        >
          <dt className="text-sm text-muted-foreground">
            <Link href={figure.href} className="after:absolute after:inset-0 focus-visible:outline-none">
              {figure.label}
            </Link>
          </dt>
          <dd className="min-w-0 text-xl font-semibold break-words tabular-nums">{figure.value}</dd>
          <dd className="line-clamp-2 text-xs text-muted-foreground">{figure.note}</dd>
        </div>
      ))}
    </dl>
  );
}

const BEAUTY_AREAS = ["Bookings", "Services", "Professionals", "Customers", "Schedule", "Finance", "Enquiries"];

function BeautyCard() {
  return (
    <Card>
      <BusinessHeader
        icon={SparklesIcon}
        title="Huzali Beauty"
        description="Beauty services"
        badge={<Badge variant="secondary">Coming soon</Badge>}
      />
      <CardContent className="flex flex-1">
        <Empty className="flex-1 gap-4 border border-dashed p-6 md:p-6">
          <EmptyHeader>
            <EmptyTitle className="text-base">Not set up yet</EmptyTitle>
            <EmptyDescription>Planned areas</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <ul className="flex flex-wrap justify-center gap-2" aria-label="Planned Beauty areas">
              {BEAUTY_AREAS.map((area) => (
                <li key={area}>
                  <Badge variant="outline" className="font-normal text-muted-foreground">
                    {area}
                  </Badge>
                </li>
              ))}
            </ul>
          </EmptyContent>
        </Empty>
      </CardContent>
      <CardFooter className="border-t">
        <Link href="/beauty" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "ml-auto")}>
          About Beauty
          <ArrowRightIcon data-icon="inline-end" />
        </Link>
      </CardFooter>
    </Card>
  );
}
