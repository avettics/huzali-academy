"use client";

import { ArrowRight, CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { formatFee, type ApplicantView } from "@/lib/admissions";
import { api } from "@/lib/api/client";

/*
 * Paying the registration fee through Paystack's hosted checkout. The
 * browser never sends an amount: the API charges the fee recorded on the
 * application. Coming back from checkout proves nothing by itself; while
 * a payment is being confirmed the page asks the API (which asks
 * Paystack) a few times, then says it will keep checking.
 */

/* Seconds between confirmation checks after returning from checkout (about two minutes in all). */
const CHECK_DELAYS = [2, 3, 5, 8, 13, 21, 34, 34];

const dueFormat = new Intl.DateTimeFormat("en-KE", {
  day: "numeric",
  month: "long",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Africa/Nairobi",
});

export function PaymentPanel({
  application,
  token,
  onUpdate,
}: {
  application: ApplicantView;
  token: string;
  onUpdate: (application: ApplicantView) => void;
}) {
  const { payment } = application;
  const fee = application.registrationFee;
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const checks = useRef(0);

  // While a payment is being confirmed, ask again with growing pauses.
  useEffect(() => {
    if (payment.state !== "processing") return;
    if (checks.current >= CHECK_DELAYS.length) {
      setGaveUp(true);
      return;
    }
    const timer = setTimeout(
      () => void check(),
      CHECK_DELAYS[checks.current] * 1000,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment.state, application]);

  async function check() {
    checks.current += 1;
    setChecking(true);
    try {
      const { data } = await api.POST(
        "/v1/public/academy/applications/current/payment/check",
        {
          headers: { authorization: `Bearer ${token}` },
        },
      );
      if (data) onUpdate(data.data);
    } catch {
      // Network trouble: the next scheduled check tries again.
    } finally {
      setChecking(false);
    }
  }

  async function pay() {
    setStarting(true);
    setMessage(null);
    try {
      const { data, error } = await api.POST(
        "/v1/public/academy/applications/current/payment",
        {
          headers: { authorization: `Bearer ${token}` },
        },
      );
      if (
        data?.data.status === "redirect" &&
        data.data.checkoutUrl.startsWith("https://")
      ) {
        window.location.assign(data.data.checkoutUrl);
        return; // Leaving the page: keep the button busy.
      }
      if (data?.data.status === "paid") {
        await check();
      } else {
        setMessage(
          (error as { error?: { message?: string } } | undefined)?.error
            ?.message ?? "Couldn’t start the payment. Please try again.",
        );
      }
    } catch {
      setMessage("Connection problem. Please try again.");
    }
    setStarting(false);
  }

  if (!fee || payment.state === "not_required") return null;

  if (payment.state === "paid") {
    return (
      <Notice>
        <CircleCheck
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-primary"
        />
        <p>
          Registration fee of {formatFee(fee)} received. Thank you, we’ll
          contact you about next steps.
        </p>
      </Notice>
    );
  }

  if (payment.state === "processing") {
    return (
      <Notice role="status">
        <LoaderCircle
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 animate-spin text-primary"
        />
        <div className="flex flex-col gap-3">
          <p>
            {gaveUp
              ? "Still confirming your payment. M-Pesa can take a few minutes."
              : "Confirming your payment…"}
          </p>
          {/* Closed the checkout without paying? The API reopens the same
              checkout, or refuses while a payment is really in progress. */}
          {payment.canPay ? (
            <p className="text-sm text-muted-foreground">
              Didn’t finish paying? Return to the payment page.
            </p>
          ) : null}
          <div className="flex flex-col gap-3 sm:flex-row">
            {payment.canPay ? (
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                disabled={starting}
                onClick={() => void pay()}
              >
                {starting ? "Opening checkout…" : "Return to payment page"}
              </Button>
            ) : null}
            {gaveUp ? (
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                disabled={checking}
                onClick={() => void check()}
              >
                {checking ? "Checking…" : "Check again"}
              </Button>
            ) : null}
          </div>
          {message ? (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          ) : null}
        </div>
      </Notice>
    );
  }

  if (payment.state === "review") {
    return (
      <Notice>
        <p>Your payment needs checking. No action needed; we’ll contact you.</p>
      </Notice>
    );
  }

  if (payment.unavailable) {
    return (
      <Notice>
        <p>Online payment is unavailable. Please try again later.</p>
      </Notice>
    );
  }

  if (!payment.canPay) return null;

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border p-5 sm:p-6">
      <div>
        <h3 className="font-heading text-xl font-semibold tracking-tight">
          Pay the registration fee
        </h3>
        <p className="mt-2 text-muted-foreground">
          {payment.state === "unsuccessful"
            ? "Your last payment didn’t go through. "
            : null}
          {fee.dueMinor < fee.amountMinor
            ? `${formatFee({ ...fee, amountMinor: fee.dueMinor })} of the ${formatFee(fee)} fee is still to pay. `
            : null}
          {payment.dueAt
            ? `Pay by ${dueFormat.format(new Date(payment.dueAt))}.`
            : "Pay to complete your application."}
        </p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button
          size="cta"
          className="w-full sm:w-auto"
          disabled={starting}
          onClick={() => void pay()}
        >
          {starting ? (
            <>
              <LoaderCircle aria-hidden="true" className="animate-spin" />
              Opening checkout…
            </>
          ) : (
            <>
              Pay {formatFee({ ...fee, amountMinor: fee.dueMinor })}
              <ArrowRight aria-hidden="true" />
            </>
          )}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        You’ll pay on a secure checkout page, then return here.
      </p>
      {message ? (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  );
}

function Notice({
  children,
  role,
}: {
  children: React.ReactNode;
  role?: "status";
}) {
  return (
    <div
      role={role}
      className="flex items-start gap-3 rounded-xl border border-border p-5 sm:p-6"
    >
      {children}
    </div>
  );
}
