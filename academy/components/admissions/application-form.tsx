"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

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
import { formatFee, type PublicIntake } from "@/lib/admissions";
import { api } from "@/lib/api/client";
import { saveApplicationAccess } from "@/lib/application-access";
import { panelVariants } from "@/components/layout/panel";
import { Eyebrow } from "@/components/layout/eyebrow";

type Props = {
  intake: PublicIntake;
  privacyNotice: { version: string; url: string };
};

type Fields =
  "programmeSlug" | "fullName" | "phone" | "email" | "privacyAcknowledged";
type Errors = Partial<Record<Fields, string>>;

/* Browser-side checks, for quick feedback only; the API decides. */
function check(values: {
  programmeSlug: string | undefined;
  fullName: string;
  phone: string;
  email: string;
  privacyAcknowledged: boolean;
}): Errors {
  const errors: Errors = {};
  if (!values.programmeSlug) errors.programmeSlug = "Choose a programme.";
  const name = values.fullName.replace(/\s+/g, " ").trim();
  if (name.length < 2 || !/\p{L}/u.test(name))
    errors.fullName = "Enter your full name.";
  if (!/^\+?[\d\s().-]{6,32}$/.test(values.phone.trim()))
    errors.phone = "Enter a valid phone number, for example 0712 345 678.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
    errors.email = "Enter a valid email address.";
  if (!values.privacyAcknowledged)
    errors.privacyAcknowledged =
      "Please confirm you have read the privacy notice.";
  return errors;
}

const FIELD_ORDER: Fields[] = [
  "programmeSlug",
  "fullName",
  "phone",
  "email",
  "privacyAcknowledged",
];

/*
 * The application: three personal details and the privacy acknowledgement.
 * The intake (and the programme, when only one is open) is context, not a
 * field. A random submission key, made once per form, lets the API treat a
 * retry (a double click, a lost response) as the same application.
 */
export function ApplicationForm({ intake, privacyNotice }: Props) {
  const router = useRouter();
  const id = useId();
  const submissionKey = useRef<string | null>(null);
  const single = intake.programmes.length === 1 ? intake.programmes[0] : null;
  const [programmeSlug, setProgrammeSlug] = useState<string | undefined>(
    single?.slug,
  );
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const programme = intake.programmes.find((p) => p.slug === programmeSlug);

  /* The programme choice is a group: focus its first option. */
  function focusField(field: Fields) {
    const target =
      field === "programmeSlug"
        ? document.querySelector<HTMLElement>(
            `#${CSS.escape(`${id}-programmeSlug`)} [role="radio"]`,
          )
        : document.getElementById(`${id}-${field}`);
    target?.focus();
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const values = {
      programmeSlug,
      fullName: String(data.get("fullName") ?? ""),
      phone: String(data.get("phone") ?? ""),
      email: String(data.get("email") ?? ""),
      privacyAcknowledged: data.get("privacyAcknowledged") === "on",
    };
    const found = check(values);
    setErrors(found);
    setFormError(null);
    const first = FIELD_ORDER.find((f) => found[f]);
    if (first) {
      focusField(first);
      return;
    }

    submissionKey.current ??= crypto.randomUUID();
    setPending(true);
    try {
      const { data: result, error } = await api.POST(
        "/v1/public/academy/applications",
        {
          body: {
            submissionKey: submissionKey.current,
            intakeSlug: intake.slug,
            programmeSlug: values.programmeSlug,
            fullName: values.fullName,
            phone: values.phone,
            email: values.email,
            privacyNoticeVersion: privacyNotice.version,
            privacyAcknowledged: true,
          },
        },
      );
      if (result) {
        saveApplicationAccess(result.data.accessToken);
        router.push("/apply/application");
        return;
      }
      const body = error as
        | {
            error?: {
              code?: string;
              message?: string;
              details?: { issues?: { path: string; message: string }[] };
            };
          }
        | undefined;
      const issues = body?.error?.details?.issues ?? [];
      const fieldErrors: Errors = {};
      for (const issue of issues) {
        if ((FIELD_ORDER as string[]).includes(issue.path))
          fieldErrors[issue.path as Fields] = issue.message;
      }
      setErrors(fieldErrors);
      const firstServer = FIELD_ORDER.find((f) => fieldErrors[f]);
      if (firstServer) focusField(firstServer);
      else
        setFormError(
          body?.error?.message ??
            "Couldn’t send your application. Please try again.",
        );
    } catch {
      setFormError("Connection problem. Please try again.");
    } finally {
      setPending(false);
    }
  }

  const describedBy = (field: Fields, help?: boolean) =>
    [help && `${id}-${field}-help`, errors[field] && `${id}-${field}-error`]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      aria-describedby={formError ? `${id}-form-error` : undefined}
    >
      <FieldGroup>
        {single ? (
          <div className={panelVariants()}>
            <Eyebrow>Programme</Eyebrow>
            <p className="mt-2 font-heading text-xl font-semibold tracking-tight">
              {single.name}
            </p>
            {single.summary ? (
              <p className="mt-1 text-sm text-muted-foreground">
                {single.summary}
              </p>
            ) : null}
          </div>
        ) : (
          <FieldSet data-invalid={errors.programmeSlug ? true : undefined}>
            <FieldLegend>Programme</FieldLegend>
            <RadioGroup
              id={`${id}-programmeSlug`}
              value={programmeSlug ?? ""}
              onValueChange={(value) => setProgrammeSlug(String(value))}
              aria-invalid={errors.programmeSlug ? true : undefined}
              aria-describedby={describedBy("programmeSlug")}
            >
              {intake.programmes.map((p) => (
                <FieldLabel key={p.slug} htmlFor={`${id}-programme-${p.slug}`}>
                  <Field orientation="horizontal">
                    <RadioGroupItem
                      value={p.slug}
                      id={`${id}-programme-${p.slug}`}
                      // Named in the server-rendered HTML too (Base UI's
                      // radio is a span; the label links only once hydrated).
                      aria-labelledby={`${id}-programme-${p.slug}-name`}
                    />
                    <FieldContent>
                      <span
                        id={`${id}-programme-${p.slug}-name`}
                        className="font-medium"
                      >
                        {p.name}
                      </span>
                      <FieldDescription>
                        Registration fee {formatFee(p.registrationFee)}
                      </FieldDescription>
                    </FieldContent>
                  </Field>
                </FieldLabel>
              ))}
            </RadioGroup>
            {errors.programmeSlug ? (
              <FieldError id={`${id}-programmeSlug-error`}>
                {errors.programmeSlug}
              </FieldError>
            ) : null}
          </FieldSet>
        )}

        <Field data-invalid={errors.fullName ? true : undefined}>
          <FieldLabel htmlFor={`${id}-fullName`}>Full name</FieldLabel>
          <Input
            id={`${id}-fullName`}
            name="fullName"
            autoComplete="name"
            required
            maxLength={200}
            aria-invalid={errors.fullName ? true : undefined}
            aria-describedby={describedBy("fullName")}
            className="h-11"
          />
          {errors.fullName ? (
            <FieldError id={`${id}-fullName-error`}>
              {errors.fullName}
            </FieldError>
          ) : null}
        </Field>

        <Field data-invalid={errors.phone ? true : undefined}>
          <FieldLabel htmlFor={`${id}-phone`}>Phone number</FieldLabel>
          <Input
            id={`${id}-phone`}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            maxLength={32}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={describedBy("phone", true)}
            className="h-11"
          />
          <FieldDescription id={`${id}-phone-help`}>
            For example 0712 345 678 or +254 712 345 678.
          </FieldDescription>
          {errors.phone ? (
            <FieldError id={`${id}-phone-error`}>{errors.phone}</FieldError>
          ) : null}
        </Field>

        <Field data-invalid={errors.email ? true : undefined}>
          <FieldLabel htmlFor={`${id}-email`}>Email address</FieldLabel>
          <Input
            id={`${id}-email`}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={254}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={describedBy("email")}
            className="h-11"
          />
          {errors.email ? (
            <FieldError id={`${id}-email-error`}>{errors.email}</FieldError>
          ) : null}
        </Field>

        <Field
          orientation="horizontal"
          data-invalid={errors.privacyAcknowledged ? true : undefined}
        >
          <Checkbox
            id={`${id}-privacyAcknowledged`}
            name="privacyAcknowledged"
            aria-invalid={errors.privacyAcknowledged ? true : undefined}
            aria-describedby={describedBy("privacyAcknowledged")}
            // Named in the server-rendered HTML too (Base UI's checkbox is a
            // span; it links the label itself only once hydrated).
            aria-labelledby={`${id}-privacyAcknowledged-label`}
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
                  href={privacyNotice.url}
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
            {errors.privacyAcknowledged ? (
              <FieldError id={`${id}-privacyAcknowledged-error`}>
                {errors.privacyAcknowledged}
              </FieldError>
            ) : null}
          </FieldContent>
        </Field>

        <div className="flex flex-col gap-4 border-t border-border pt-6">
          <p className="text-base" aria-live="polite">
            {programme ? (
              <>
                Registration fee{" "}
                <span className="font-semibold">
                  {formatFee(programme.registrationFee)}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">
                Choose a programme to see the fee.
              </span>
            )}
          </p>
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
                Sending…
              </>
            ) : (
              <>
                Proceed to Payment
                <ArrowRight aria-hidden="true" />
              </>
            )}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
