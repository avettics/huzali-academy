"use client";

import { ArrowRight, CircleAlert, LoaderCircle, Lock } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Tick } from "@/components/layout/tick";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { api, onlineFeaturesEnabled } from "@/lib/api/client";
import { contactEmail } from "@/lib/contact";
import {
  formatShillings,
  type SupportForm as Settings,
  type SupportState,
} from "@/lib/support-format";

/*
 * A contribution: name, email and an amount (a preset or a custom amount),
 * then the secure hosted checkout. Coming back from checkout proves
 * nothing by itself: the page asks the API, which asks the payment
 * provider, and shows only what it confirms.
 *
 * The form always shows. When its settings said contributions are off (or
 * couldn't be read), submitting asks the API again: it carries on if they
 * are on by then, and otherwise says so without starting a payment.
 */

type Fields = "fullName" | "email" | "amount" | "privacyAcknowledged";
type Errors = Partial<Record<Fields, string>>;
// The order the fields appear in, so focus goes to the first visible error.
const FIELD_ORDER: Fields[] = [
  "amount",
  "fullName",
  "email",
  "privacyAcknowledged",
];
const CUSTOM = "custom";
const REFERENCE = /^HZS-[A-Z0-9]{16}$/;

const UNAVAILABLE = `Online contributions aren’t available right now, and nothing has been charged. Please try again later or email us at ${contactEmail.display}.`;

/* The current privacy notice version, or null while contributions are off. */
async function currentNoticeVersion(settings: Settings) {
  if (settings.available && settings.privacyNotice)
    return settings.privacyNotice.version;
  if (!onlineFeaturesEnabled) return null;
  const { data } = await api.GET("/v1/public/academy/support/form", {
    cache: "no-store",
  });
  return data?.data.available
    ? (data.data.privacyNotice?.version ?? null)
    : null;
}

/* Seconds between confirmation checks after returning (about two minutes). */
const CHECK_DELAYS = [2, 3, 5, 8, 13, 21, 34, 34];

type Result = {
  reference: string;
  status: SupportState;
  amountMinor?: number;
  currency?: string;
};

export function SupportForm({ settings }: { settings: Settings }) {
  const id = useId();
  // Set only when coming back from checkout; `checks` counts confirmations asked.
  const [result, setResult] = useState<(Result & { checks: number }) | null>(
    null,
  );

  // Back from checkout: read the reference once, then tidy the address.
  useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get(
      "reference",
    );
    if (window.location.search)
      window.history.replaceState(null, "", window.location.pathname);
    // The address exists only in the browser, so it is read after hydration.
    if (reference && REFERENCE.test(reference))
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResult({ reference, status: "pending", checks: 0 });
  }, []);

  // Ask while the contribution is being confirmed, with growing pauses.
  useEffect(() => {
    if (!result || result.status !== "pending") return;
    if (result.checks > CHECK_DELAYS.length) return;
    const delay = result.checks === 0 ? 0 : CHECK_DELAYS[result.checks - 1];
    const { reference, checks } = result;
    const timer = setTimeout(async () => {
      let next: Result | null = null;
      try {
        const { data } = await api.GET(
          "/v1/public/academy/support/contributions/{reference}",
          { params: { path: { reference } } },
        );
        next = data?.data ?? null;
      } catch {
        // Network trouble: the next scheduled check tries again.
      }
      setResult((r) =>
        r && r.reference === reference
          ? { ...r, ...next, checks: checks + 1 }
          : r,
      );
    }, delay * 1000);
    return () => clearTimeout(timer);
  }, [result]);

  if (result) {
    return (
      <Outcome
        result={result}
        stillChecking={result.checks <= CHECK_DELAYS.length}
        onStartAgain={() => setResult(null)}
      />
    );
  }
  return (
    <>
      <h3 className="mb-6 font-heading text-2xl leading-tight font-semibold tracking-tight text-balance text-foreground">
        Make a contribution
      </h3>
      <ContributionForm id={id} settings={settings} />
    </>
  );
}

function ContributionForm({
  id,
  settings,
}: {
  id: string;
  settings: Settings;
}) {
  const presets = settings.presetAmountsMinor;
  const [choice, setChoice] = useState<string>(
    presets.length ? String(presets[0]) : CUSTOM,
  );
  // Mirrors the custom amount box, for the button label only; the
  // submission still reads the form.
  const [customAmount, setCustomAmount] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // One key per distinct submission: a retry of the same details resumes it.
  const submission = useRef<{ key: string; signature: string } | null>(null);

  const min = settings.minimumMinor / 100;
  const max = settings.maximumMinor / 100;
  const limits = `${formatShillings(settings.minimumMinor, settings.currency)} to ${formatShillings(settings.maximumMinor, settings.currency)}`;

  // The amount the button names: the chosen preset, or a custom amount once
  // it is a whole number within the limits; otherwise none.
  const selected =
    choice === CUSTOM ? Number(customAmount.trim()) : Number(choice) / 100;
  const label =
    (choice !== CUSTOM || customAmount.trim() !== "") &&
    Number.isInteger(selected) &&
    selected >= min &&
    selected <= max
      ? `Contribute ${formatShillings(selected * 100, settings.currency)}`
      : "Contribute";

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const fullName = String(data.get("fullName") ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const email = String(data.get("email") ?? "").trim();
    const custom = String(data.get("customAmount") ?? "").trim();
    const shillings = choice === CUSTOM ? Number(custom) : Number(choice) / 100;

    const found: Errors = {};
    if (fullName.length < 2 || !/\p{L}/u.test(fullName))
      found.fullName = "Enter your full name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      found.email = "Enter a valid email address.";
    if (choice === CUSTOM && !custom) found.amount = "Enter an amount.";
    else if (!Number.isInteger(shillings))
      found.amount = "Enter a whole number of shillings.";
    else if (shillings < min || shillings > max)
      found.amount = `Enter an amount from ${limits}.`;
    if (data.get("privacyAcknowledged") !== "on")
      found.privacyAcknowledged =
        "Please confirm you have read the privacy notice.";
    setErrors(found);
    setFormError(null);
    const first = FIELD_ORDER.find((f) => found[f]);
    if (first) {
      document
        .getElementById(
          first === "amount" && choice !== CUSTOM
            ? `${id}-amount-${choice}`
            : `${id}-${first === "amount" ? "customAmount" : first}`,
        )
        ?.focus();
      return;
    }

    const amountMinor = shillings * 100;
    const signature = `${email.toLowerCase()}|${amountMinor}`;
    if (submission.current?.signature !== signature)
      submission.current = { key: crypto.randomUUID(), signature };

    setPending(true);
    try {
      const privacyNoticeVersion = await currentNoticeVersion(settings);
      if (!privacyNoticeVersion) {
        setFormError(UNAVAILABLE);
        setPending(false);
        return;
      }
      const { data: started, error } = await api.POST(
        "/v1/public/academy/support/contributions",
        {
          body: {
            submissionKey: submission.current.key,
            fullName,
            email,
            amountMinor,
            privacyNoticeVersion,
            privacyAcknowledged: true,
          },
        },
      );
      const checkoutUrl = started?.data.checkoutUrl;
      if (checkoutUrl?.startsWith("https://")) {
        window.location.assign(checkoutUrl);
        return; // Leaving the page: keep the button busy.
      }
      if (started) {
        setFormError(
          started.data.status === "succeeded"
            ? "This contribution has already been received. Thank you."
            : "Couldn’t open the payment page. Please try again.",
        );
      } else {
        const body = error as
          | {
              error?: {
                code?: string;
                message?: string;
                details?: { issues?: { path: string; message: string }[] };
              };
            }
          | undefined;
        const fieldErrors: Errors = {};
        for (const issue of body?.error?.details?.issues ?? []) {
          const field = issue.path === "amountMinor" ? "amount" : issue.path;
          if ((FIELD_ORDER as string[]).includes(field))
            fieldErrors[field as Fields] = issue.message;
        }
        if (body?.error?.code === "conflict") submission.current = null;
        setErrors(fieldErrors);
        if (!FIELD_ORDER.some((f) => fieldErrors[f]))
          setFormError(
            body?.error?.message ??
              "Couldn’t start your contribution. Please try again.",
          );
      }
    } catch {
      setFormError("Connection problem. Please try again.");
    }
    setPending(false);
  }

  const describedBy = (field: Fields, help?: string) =>
    [help, errors[field] && `${id}-${field}-error`].filter(Boolean).join(" ") ||
    undefined;
  const invalid = (field: Fields) => (errors[field] ? true : undefined);
  const error = (field: Fields) =>
    errors[field] ? (
      <FieldError id={`${id}-${field}-error`}>{errors[field]}</FieldError>
    ) : null;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      aria-describedby={formError ? `${id}-form-error` : undefined}
    >
      <FieldGroup>
        <FieldSet data-invalid={invalid("amount")}>
          <FieldLegend>Amount</FieldLegend>
          <FieldDescription id={`${id}-amount-help`}>
            Choose an amount or enter your own.
          </FieldDescription>
          <RadioGroup
            value={choice}
            onValueChange={(value) => setChoice(String(value))}
            aria-describedby={describedBy("amount", `${id}-amount-help`)}
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            {presets.map((amount) => (
              <FieldLabel
                key={amount}
                htmlFor={`${id}-amount-${amount}`}
                className="rounded-lg bg-background"
              >
                <Field orientation="horizontal" className="min-h-11">
                  <RadioGroupItem
                    id={`${id}-amount-${amount}`}
                    value={String(amount)}
                    aria-labelledby={`${id}-amount-${amount}-name`}
                    aria-invalid={invalid("amount")}
                  />
                  <span
                    id={`${id}-amount-${amount}-name`}
                    className="font-semibold tabular-nums"
                  >
                    {formatShillings(amount, settings.currency)}
                  </span>
                </Field>
              </FieldLabel>
            ))}
            <FieldLabel
              htmlFor={`${id}-amount-${CUSTOM}`}
              className="col-span-full rounded-lg bg-background"
            >
              <Field orientation="horizontal" className="min-h-11">
                <RadioGroupItem
                  id={`${id}-amount-${CUSTOM}`}
                  value={CUSTOM}
                  aria-labelledby={`${id}-amount-${CUSTOM}-name`}
                  aria-invalid={invalid("amount")}
                />
                <span
                  id={`${id}-amount-${CUSTOM}-name`}
                  className="font-semibold"
                >
                  Other amount
                </span>
              </Field>
            </FieldLabel>
          </RadioGroup>
          {choice === CUSTOM ? (
            <Field data-invalid={invalid("amount")}>
              <FieldLabel htmlFor={`${id}-customAmount`}>
                Your amount ({settings.currency})
              </FieldLabel>
              <Input
                id={`${id}-customAmount`}
                name="customAmount"
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                step={1}
                autoFocus
                value={customAmount}
                onChange={(event) => setCustomAmount(event.target.value)}
                aria-invalid={invalid("amount")}
                aria-describedby={describedBy("amount", `${id}-custom-help`)}
                className="h-11 bg-background sm:max-w-60"
              />
              <FieldDescription id={`${id}-custom-help`}>
                From {limits}.
              </FieldDescription>
            </Field>
          ) : null}
          {error("amount")}
        </FieldSet>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field data-invalid={invalid("fullName")}>
            <FieldLabel htmlFor={`${id}-fullName`}>Full name</FieldLabel>
            <Input
              id={`${id}-fullName`}
              name="fullName"
              autoComplete="name"
              required
              maxLength={200}
              aria-invalid={invalid("fullName")}
              aria-describedby={describedBy("fullName")}
              className="h-11 bg-background"
            />
            {error("fullName")}
          </Field>
          <Field data-invalid={invalid("email")}>
            <FieldLabel htmlFor={`${id}-email`}>Email address</FieldLabel>
            <Input
              id={`${id}-email`}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              maxLength={254}
              aria-invalid={invalid("email")}
              aria-describedby={describedBy("email")}
              className="h-11 bg-background"
            />
            {error("email")}
          </Field>
        </div>

        <Field
          orientation="horizontal"
          data-invalid={invalid("privacyAcknowledged")}
        >
          <Checkbox
            id={`${id}-privacyAcknowledged`}
            name="privacyAcknowledged"
            className="bg-background"
            aria-labelledby={`${id}-privacyAcknowledged-label`}
            aria-invalid={invalid("privacyAcknowledged")}
            aria-describedby={describedBy("privacyAcknowledged")}
          />
          <FieldContent>
            <FieldLabel
              id={`${id}-privacyAcknowledged-label`}
              htmlFor={`${id}-privacyAcknowledged`}
              className="font-normal"
            >
              <span>
                I have read the{" "}
                <a
                  href={settings.privacyNotice?.url ?? "/privacy-notice"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
                >
                  privacy notice
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                .
              </span>
            </FieldLabel>
            <FieldDescription>
              We use your details only to process and acknowledge your
              contribution.
            </FieldDescription>
            {error("privacyAcknowledged")}
          </FieldContent>
        </Field>

        <div className="flex flex-col gap-4 border-t border-border pt-6">
          {formError ? (
            <p
              id={`${id}-form-error`}
              role="alert"
              className="text-sm font-medium text-destructive"
            >
              {formError}
            </p>
          ) : null}
          <Button
            type="submit"
            size="cta"
            disabled={pending}
            className="w-full sm:w-auto sm:self-start"
          >
            {pending ? (
              <>
                <LoaderCircle aria-hidden="true" className="animate-spin" />
                Opening secure payment…
              </>
            ) : (
              <>
                <Lock aria-hidden="true" />
                {label}
              </>
            )}
          </Button>
          <p className="text-sm text-muted-foreground">
            You’ll pay by M-Pesa or card on a secure payment page, then return
            here.
          </p>
        </div>
      </FieldGroup>
    </form>
  );
}

function Outcome({
  result,
  stillChecking,
  onStartAgain,
}: {
  result: Result;
  stillChecking: boolean;
  onStartAgain: () => void;
}) {
  const amount =
    result.amountMinor !== undefined
      ? formatShillings(result.amountMinor, result.currency)
      : null;
  const content = {
    succeeded: {
      icon: <Tick className="size-6" />,
      title: "Thank you for your support.",
      text: `Your contribution${amount ? ` of ${amount}` : ""} has been received.`,
      action: "Make another contribution",
    },
    pending: {
      icon: stillChecking ? (
        <LoaderCircle
          aria-hidden="true"
          className="animate-spin text-primary"
        />
      ) : (
        <CircleAlert aria-hidden="true" className="text-primary" />
      ),
      title: stillChecking
        ? "Confirming your contribution…"
        : "Your contribution is still being confirmed.",
      text: stillChecking
        ? "This usually takes a few moments. Please keep this page open."
        : "If you completed the payment, there’s nothing more to do: we’ll confirm it shortly.",
      action: stillChecking ? null : "Back to the form",
    },
    cancelled: {
      icon: (
        <CircleAlert aria-hidden="true" className="text-muted-foreground" />
      ),
      title: "Your contribution wasn’t completed.",
      text: "The payment was cancelled, so nothing was charged.",
      action: "Try again",
    },
    failed: {
      icon: <CircleAlert aria-hidden="true" className="text-destructive" />,
      title: "Your payment didn’t go through.",
      text: "Nothing was charged. Please try again, or use another payment method.",
      action: "Try again",
    },
  }[result.status];

  return (
    <div
      role="status"
      className="flex items-start gap-3 [&>svg]:mt-1 [&>svg]:size-6 [&>svg]:shrink-0"
    >
      {content.icon}
      <div>
        <p className="font-heading text-2xl font-semibold tracking-tight">
          {content.title}
        </p>
        <p className="mt-2 text-muted-foreground">{content.text}</p>
        <p className="mt-2 font-mono text-sm text-muted-foreground">
          Reference: {result.reference}
        </p>
        {content.action ? (
          <Button
            type="button"
            variant="outline"
            size="cta"
            onClick={onStartAgain}
            className="mt-6 w-full sm:w-auto"
          >
            {content.action}
            <ArrowRight aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
