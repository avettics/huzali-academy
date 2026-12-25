"use client";

import { ArrowRight, CircleCheck, LoaderCircle } from "lucide-react";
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
  const name = values.fullName.replace(/\s+/g, " ").trim();
  if (name.length < 2 || !/\p{L}/u.test(name))
    errors.fullName = "Enter your full name.";
  if (kind === "partnership" && !values.organisation.trim())
    errors.organisation = "Enter your organisation’s name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
    errors.email = "Enter a valid email address.";
  if (values.phone.trim() && !/^\+?[\d\s().-]{6,32}$/.test(values.phone.trim()))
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
        setSent(true);
        return;
      }
      const body = error as
        | {
            error?: {
              message?: string;
              details?: { issues?: { path: string; message: string }[] };
            };
          }
        | undefined;
      const fieldErrors: Errors = {};
      for (const issue of body?.error?.details?.issues ?? []) {
        if ((FIELD_ORDER as string[]).includes(issue.path))
          fieldErrors[issue.path as Fields] = issue.message;
      }
      setErrors(fieldErrors);
      const firstServer = FIELD_ORDER.find((f) => fieldErrors[f]);
      if (firstServer) document.getElementById(`${id}-${firstServer}`)?.focus();
      else
        setFormError(
          body?.error?.message ??
            "Couldn’t send your message. Please try again.",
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
        role="status"
        className={cn(
          panelVariants({ padding: "roomy" }),
          "flex items-start gap-3",
        )}
      >
        <CircleCheck
          aria-hidden="true"
          className="mt-0.5 size-6 shrink-0 text-primary"
        />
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

  const describedBy = (field: Fields, help?: boolean) =>
    [help && `${id}-${field}-help`, errors[field] && `${id}-${field}-error`]
      .filter(Boolean)
      .join(" ") || undefined;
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

        <Field
          orientation="horizontal"
          data-invalid={invalid("privacyAcknowledged")}
        >
          <Checkbox
            id={`${id}-privacyAcknowledged`}
            name="privacyAcknowledged"
            className="bg-background"
            aria-invalid={invalid("privacyAcknowledged")}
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
            <FieldDescription>
              We use your details only to reply to you.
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
                Sending…
              </>
            ) : (
              <>
                {partnership ? "Send partnership request" : "Send message"}
                <ArrowRight aria-hidden="true" />
              </>
            )}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
