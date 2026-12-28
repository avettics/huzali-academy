"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { eyebrowClassName } from "@/components/layout/eyebrow";
import { Tick } from "@/components/layout/tick";
import { Button, buttonVariants } from "@/components/ui/button";
import { PaymentPanel } from "@/components/admissions/payment-panel";
import { usePageRestored } from "@/hooks/use-page-restored";
import { formatFee, type ApplicantView } from "@/lib/admissions";
import { api } from "@/lib/api/client";
import {
  clearApplicationAccess,
  readApplicationAccess,
} from "@/lib/application-access";
import { cn } from "@/lib/utils";

const STATUS: Record<ApplicantView["status"], string> = {
  submitted: "Received",
  under_review: "Under review",
  waitlisted: "On the waiting list",
  accepted: "Accepted",
  rejected: "Not successful",
  withdrawn: "Withdrawn",
  lapsed: "Closed: the registration fee was not paid in time",
};

const FEE_STATE: Record<
  NonNullable<ApplicantView["registrationFee"]>["state"],
  string
> = {
  unpaid: "Not yet paid",
  paid: "Paid",
  waived: "Waived",
  cancelled: "Cancelled",
};

type State =
  | { kind: "loading" }
  | { kind: "no-access" }
  | { kind: "expired" }
  | { kind: "error" }
  | { kind: "ready"; application: ApplicantView; token: string };

/*
 * An applicant's own application, read with the access token this tab holds.
 * Without a valid token nothing is shown: a reference number alone grants
 * nothing.
 */
export function ApplicationStatus() {
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    const token = readApplicationAccess();
    if (!token) return setState({ kind: "no-access" });
    // Back from checkout, Paystack adds its own query parameters: not needed, not kept.
    if (window.location.search)
      window.history.replaceState(null, "", window.location.pathname);
    setState({ kind: "loading" });
    try {
      const { data, response } = await api.GET(
        "/v1/public/academy/applications/current",
        {
          headers: { authorization: `Bearer ${token}` },
          cache: "no-store",
        },
      );
      if (data)
        return setState({ kind: "ready", application: data.data, token });
      if (response.status === 401) {
        clearApplicationAccess();
        return setState({ kind: "expired" });
      }
      setState({ kind: "error" });
    } catch {
      setState({ kind: "error" });
    }
  }, []);

  useEffect(() => {
    // Reads session storage and the URL fragment, which exist only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // A link opened in a tab already showing this page changes only the fragment.
    const onHashChange = () => void load();
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [load]);

  // Back from checkout with the page as it was left: ask where things stand.
  usePageRestored(() => void load());

  if (state.kind === "loading") {
    return (
      <p
        role="status"
        className="flex items-center gap-2 text-muted-foreground"
      >
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
        Loading your application…
      </p>
    );
  }
  if (state.kind !== "ready") {
    const message = {
      "no-access":
        "Open this page on the device you applied from, or use the link we send you.",
      expired: "This link has expired.",
      error: "Couldn’t load your application. Please try again.",
    }[state.kind];
    return (
      <div className="flex flex-col gap-6">
        <p
          className="text-base text-muted-foreground sm:text-lg"
          role={state.kind === "error" ? "alert" : undefined}
        >
          {message}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          {state.kind === "error" ? (
            <Button
              size="cta"
              onClick={() => void load()}
              className="w-full sm:w-auto"
            >
              Try again
            </Button>
          ) : null}
          <Link
            href="/contact"
            className={cn(
              buttonVariants({ variant: "outline", size: "cta" }),
              "w-full sm:w-auto",
            )}
          >
            Contact the Academy
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  const { application, token } = state;
  const fee = application.registrationFee;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-start gap-3">
        <Tick className="mt-1 size-6" />
        <div>
          <h2 className="font-heading text-2xl font-semibold tracking-tight">
            Application received
          </h2>
          <p className="mt-2 text-muted-foreground">
            Keep your reference. Paying doesn’t guarantee admission.
          </p>
        </div>
      </div>

      <dl className="grid gap-x-8 gap-y-5 rounded-xl bg-surface-alt p-5 sm:grid-cols-2 sm:p-6">
        <Detail label="Application reference">
          <span className="font-mono text-lg font-semibold tracking-wider">
            {application.reference}
          </span>
        </Detail>
        <Detail label="Status">{STATUS[application.status]}</Detail>
        <Detail label="Programme">{application.programme}</Detail>
        <Detail label="Intake">
          {application.intake} · {application.edition}
        </Detail>
        {fee ? (
          <Detail label="Registration fee">
            {formatFee(fee)} · {FEE_STATE[fee.state]}
            {fee.state === "unpaid" && fee.dueMinor < fee.amountMinor
              ? ` · ${formatFee({ ...fee, amountMinor: fee.dueMinor })} to pay`
              : null}
          </Detail>
        ) : null}
      </dl>

      <PaymentPanel
        application={application}
        token={token}
        onUpdate={(next) =>
          setState({ kind: "ready", application: next, token })
        }
      />
    </div>
  );
}

function Detail({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <dt className={eyebrowClassName}>{label}</dt>
      <dd className="mt-1.5 text-base">{children}</dd>
    </div>
  );
}
