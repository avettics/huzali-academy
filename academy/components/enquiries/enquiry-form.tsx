"use client";

import { ArrowRight } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";

import { FormError, SubmitButton } from "@/components/forms/form-submit";
import { PrivacyAcknowledgement } from "@/components/forms/privacy-acknowledgement";
import { Tick } from "@/components/layout/tick";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api/client";
import {
  focusOnMount,
  isEmail,
  isFullName,
  isPhone,
  readApiError,
} from "@/lib/forms";
import { panelVariants } from "@/components/layout/panel";
import { cn } from "@/lib/utils";

/*
 * A partnership request (Partnerships page) or a general message (Contact
 * page), sent to the Academy's admin inbox. A random submission key, made
 * once per form, lets the API treat a retry as the same message.
 */

type Kind = "partnership" | "contact";
type Fields =
  | "fullName"
  | "organisation"
  | "organisationType"
  | "email"
  | "phone"
  | "message"
  | "privacyAcknowledged";
type Errors = Partial<Record<Fields, string>>;

const FIELD_ORDER: Fields[] = [
  "fullName",
  "organisation",
  "organisationType",
  "email",
  "phone",
  "message",
  "privacyAcknowledged",
];

type Values = Record<Exclude<Fields, "privacyAcknowledged">, string> & {
  privacyAcknowledged: boolean;
};

/* Browser-side checks, for quick feedback only; the API decides. */
function check(kind: Kind, values: Values): Errors {
  const errors: Errors = {};
  if (!isFullName(values.fullName)) errors.fullName = "Enter your full name.";
  if (kind === "partnership" && !values.organisation.trim())
    errors.organisation = "Enter your organisation’s name.";
  if (!isEmail(values.email)) errors.email = "Enter a valid email address.";
  if (values.phone.trim() && !isPhone(values.phone))
    errors.phone = "Enter a valid phone number, or leave it empty.";
  if (values.message.trim().length < 10)
    errors.message = "Tell us a little more (at least 10 characters).";
  if (!values.privacyAcknowledged)
    errors.privacyAcknowledged =
      "Please confirm you have read the privacy notice.";
  return errors;
}

export function EnquiryForm({
  kind,
  privacyNotice,
  organisationTypes = [],
}: {
  kind: Kind;
  privacyNotice: { version: string; url: string };
  /* Partnerships: the kinds of partner the page describes. */
  organisationTypes?: string[];
}) {
  const id = useId();
  const submissionKey = useRef<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const partnership = kind === "partnership";

  // Next.js keeps this page's state when the visitor moves on: coming back
  // later shows a fresh form rather than an old "thank you".
  useLayoutEffect(() => () => setSent(false), []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "");
    const values: Values = {
      fullName: text("fullName"),
      organisation: text("organisation"),
      organisationType: text("organisationType"),
      email: text("email"),
      phone: text("phone"),
      message: text("message"),
      privacyAcknowledged: data.get("privacyAcknowledged") === "on",
    };
    const found = check(kind, values);
    setErrors(found);
    setFormError(null);
    const first = FIELD_ORDER.find((f) => found[f]);
    if (first) {
      document.getElementById(`${id}-${first}`)?.focus();
      return;
    }

    submissionKey.current ??= crypto.randomUUID();
    setPending(true);
    try {
      const { data: result, error } = await api.POST(
        "/v1/public/academy/enquiries",
        {
          body: {
            submissionKey: submissionKey.current,
            kind,
            fullName: values.fullName,
            email: values.email,
            phone: values.phone.trim() || null,
            organisation: partnership ? values.organisation : null,
            organisationType: partnership
              ? values.organisationType || null
              : null,
            message: values.message,
            privacyNoticeVersion: privacyNotice.version,
            privacyAcknowledged: true,
          },
        },
      );
      if (result) {
        submissionKey.current = null;
        setSent(true);
        return;
      }
      const { issues, message } = readApiError(error);
      const fieldErrors: Errors = {};
      for (const issue of issues) {
        if ((FIELD_ORDER as string[]).includes(issue.path))
          fieldErrors[issue.path as Fields] = issue.message;
      }
      setErrors(fieldErrors);
      const firstServer = FIELD_ORDER.find((f) => fieldErrors[f]);
      if (firstServer) document.getElementById(`${id}-${firstServer}`)?.focus();
      else
        setFormError(
          message ?? "Couldn’t send your message. Please try again.",
        );
    } catch {
      setFormError("Connection problem. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div
        // Focused in place of the form, so screen readers read it out.
        ref={focusOnMount}
        tabIndex={-1}
        className={cn(
          panelVariants({ padding: "roomy" }),
          "flex items-start gap-3 outline-none",
        )}
      >
        <Tick className="mt-1 size-6" />
        <div>
          <p className="font-heading text-2xl font-semibold tracking-tight">
            Thank you, we’ve received your {partnership ? "request" : "message"}
            .
          </p>
          <p className="mt-2 text-muted-foreground">
            We’ll get back to you by email
            {partnership ? " about partnering with us" : ""}.
          </p>
        </div>
      </div>
    );
  }

  const describedBy = (field: Fields) =>
    errors[field] ? `${id}-${field}-error` : undefined;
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

          {partnership ? (
            <Field data-invalid={invalid("organisation")}>
              <FieldLabel htmlFor={`${id}-organisation`}>
                Organisation
              </FieldLabel>
              <Input
                id={`${id}-organisation`}
                name="organisation"
                autoComplete="organization"
                required
                maxLength={200}
                aria-invalid={invalid("organisation")}
                aria-describedby={describedBy("organisation")}
                className="h-11 bg-background"
              />
              {error("organisation")}
            </Field>
          ) : null}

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

          <Field data-invalid={invalid("phone")}>
            <FieldLabel htmlFor={`${id}-phone`}>
              Phone number{" "}
              <span className="font-normal text-muted-foreground">
                (optional)
              </span>
            </FieldLabel>
            <Input
              id={`${id}-phone`}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={32}
              aria-invalid={invalid("phone")}
              aria-describedby={describedBy("phone")}
              className="h-11 bg-background"
            />
            {error("phone")}
          </Field>

          {partnership && organisationTypes.length > 0 ? (
            <Field data-invalid={invalid("organisationType")}>
              <FieldLabel htmlFor={`${id}-organisationType`}>
                Type of partner{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </FieldLabel>
              <Select name="organisationType" defaultValue={null}>
                <SelectTrigger
                  id={`${id}-organisationType`}
                  className="w-full bg-background data-[size=default]:h-11"
                >
                  <SelectValue placeholder="Choose one" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {organisationTypes.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>

        <Field data-invalid={invalid("message")}>
          <FieldLabel htmlFor={`${id}-message`}>
            {partnership ? "How would you like to partner with us?" : "Message"}
          </FieldLabel>
          <Textarea
            id={`${id}-message`}
            name="message"
            required
            maxLength={5000}
            rows={5}
            className="min-h-32 bg-background"
            aria-invalid={invalid("message")}
            aria-describedby={describedBy("message")}
          />
          {error("message")}
        </Field>

        <PrivacyAcknowledgement
          id={`${id}-privacyAcknowledged`}
          noticeUrl={privacyNotice.url}
          description="We use your details only to reply to you."
          error={errors.privacyAcknowledged}
        />

        <div className="flex flex-col gap-4 border-t border-border pt-6">
          {formError ? (
            <FormError id={`${id}-form-error`} message={formError} />
          ) : null}
          <SubmitButton pending={pending} pendingLabel="Sending…">
            {partnership ? "Send partnership request" : "Send message"}
            <ArrowRight aria-hidden="true" />
          </SubmitButton>
        </div>
      </FieldGroup>
    </form>
  );
}
