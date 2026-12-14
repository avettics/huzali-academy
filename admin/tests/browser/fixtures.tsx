/*
 * FIXTURES ONLY. These render the real shell and page components in a real
 * browser with invented, clearly fake data. They do not exercise Clerk or
 * the API, and they are not evidence that live authentication works.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ClipboardListIcon, GraduationCapIcon, LayoutDashboardIcon, ShieldCheckIcon, WalletIcon } from "lucide-react";
import { ThemeProvider } from "next-themes";

import { ShellFrame } from "@/components/layout/shell-frame";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { NavSection } from "@/lib/permissions/navigation";
import type { AdminIdentity, Permission } from "@/lib/permissions/permissions";

export const FIXTURE_PERMISSIONS: Permission[] = [
  "academy.applications.read",
  "academy.applications.review",
  "academy.payments.manage",
  "academy.enrollments.manage",
  "academy.intakes.manage",
  "platform.audit.read",
];

export const fixtureIdentity: AdminIdentity = {
  adminUserId: "00000000-0000-4000-8000-0000000000aa",
  email: "fixture.admin@example.test",
  displayName: "Fixture Administrator",
  permissions: FIXTURE_PERMISSIONS,
};

/* Same text as the API's permission catalogue (api/src/auth/permissions.ts). */
export const fixtureCatalogue = [
  {
    key: "academy.applications.read",
    namespace: "academy",
    description: "View applications and applicants' personal details.",
  },
  {
    key: "academy.applications.review",
    namespace: "academy",
    description: "Review applications and record admission decisions.",
  },
  {
    key: "academy.payments.manage",
    namespace: "academy",
    description:
      "View balances and online payments, re-check payments with Paystack, resolve payment issues, reverse payments.",
  },
  {
    key: "academy.enrollments.manage",
    namespace: "academy",
    description: "Enrol accepted applicants and manage enrolments and classes.",
  },
  {
    key: "academy.intakes.manage",
    namespace: "academy",
    description: "Configure intakes, programme offerings, capacities and classes.",
  },
  { key: "platform.audit.read", namespace: "platform", description: "Read the audit log." },
];

/*
 * Navigation with the planned pages marked ready, to show the expandable
 * groups and collapsed menus. In the real app a page stays hidden until it
 * is built (see the "real navigation config" test for what is live).
 */
export const fixtureNavigation: NavSection[] = [
  { modules: [{ title: "Dashboard", icon: LayoutDashboardIcon, href: "/", ready: true }] },
  {
    title: "Academy",
    modules: [
      {
        title: "Admissions",
        icon: ClipboardListIcon,
        pages: [
          { title: "Applications", href: "/admissions/applications", ready: true },
          { title: "Enrollments", href: "/admissions/enrollments", ready: true },
        ],
      },
      {
        title: "Academy setup",
        icon: GraduationCapIcon,
        pages: [
          { title: "Intakes", href: "/academy/intakes", ready: true },
          { title: "Programmes", href: "/academy/programmes", ready: true },
          { title: "Editions", href: "/academy/editions", ready: true },
          { title: "Locations", href: "/academy/locations", ready: true },
        ],
      },
    ],
  },
  {
    title: "Finance",
    modules: [{ title: "Payments", icon: WalletIcon, href: "/finance/payments", ready: true }],
  },
  {
    title: "Administration",
    modules: [
      {
        title: "Platform",
        icon: ShieldCheckIcon,
        pages: [
          { title: "Administrators", href: "/administration/administrators", ready: true },
          { title: "Settings", href: "/administration/settings", ready: true },
          { title: "Audit log", href: "/administration/audit", ready: true },
        ],
      },
    ],
  },
];

export function makeFixtureQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchInterval: false } },
  });
}

export function Providers({ theme = "light", children }: { theme?: "light" | "dark"; children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" forcedTheme={theme} disableTransitionOnChange>
      <TooltipProvider>{children}</TooltipProvider>
    </ThemeProvider>
  );
}

export function FixtureShell({
  theme = "light",
  sections = fixtureNavigation,
  defaultOpen = true,
  children,
}: {
  theme?: "light" | "dark";
  sections?: NavSection[];
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Providers theme={theme}>
      <QueryClientProvider client={makeFixtureQueryClient()}>
        <ShellFrame
          sections={sections}
          user={{ name: fixtureIdentity.displayName, email: fixtureIdentity.email }}
          defaultOpen={defaultOpen}
          onAccount={() => undefined}
          onSignOut={() => undefined}
        >
          {children}
        </ShellFrame>
      </QueryClientProvider>
    </Providers>
  );
}

/* A dashboard summary as GET /v1/admin/overview returns it. Fixture values only. */
export const fixtureOverview = {
  admissions: {
    new: 3,
    underReview: 1,
    waitlisted: 0,
    accepted: 2,
    awaitingDecision: 4,
    lastSevenDays: 3,
    recent: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        reference: "HZ-TEST-0001",
        fullName: "Fixture Applicant",
        status: "submitted",
        submittedAt: "2026-12-14T09:00:00.000Z",
        programme: "Fixture Programme",
      },
    ],
  },
  payments: {
    lastThirtyDays: [{ currency: "KES", amountMinor: 30000, payments: 3 }],
    inProgress: 1,
    openIssues: 0,
  },
  intakes: {
    published: [
      {
        id: "00000000-0000-4000-8000-000000000002",
        name: "Fixture Intake",
        opensOn: "2026-12-01",
        closesOn: "2027-01-15",
        applications: 6,
        window: "open",
      },
    ],
    drafts: 1,
  },
  enrollments: { active: 12, pending: 2, deferred: 1, awaitingEnrolment: 1 },
  enquiries: {
    newPartnership: 1,
    newContact: 0,
    recent: [
      {
        id: "00000000-0000-4000-8000-000000000003",
        kind: "partnership",
        status: "new",
        fullName: "Fixture Partner",
        organisation: "Fixture Org",
        submittedAt: "2026-12-14T10:00:00.000Z",
      },
    ],
  },
};
