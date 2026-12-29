"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";

import { FormError } from "./form-error";
import { RequiredFieldsNote } from "./form-field";
import { SubmitButton } from "./submit-button";

/*
 * A short create/edit form in a dialog. The caller owns the form state
 * (react-hook-form) and passes its submit handler. While saving, the dialog
 * cannot be dismissed, so the administrator always sees whether the change
 * was recorded; a failure stays visible inside the dialog. On a small screen the
 * fields scroll, and the title and buttons stay in view.
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  pendingLabel = "Saving…",
  pending,
  error,
  onSubmit,
  wide = false,
  requiredNote = true,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  pending: boolean;
  error?: { message: string; requestId?: string } | null;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  wide?: boolean;
  /* Explain the asterisk; turn off for forms without required fields. */
  requiredNote?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (pending ? undefined : onOpenChange(next))}>
      <DialogContent className={wide ? "sm:max-w-xl" : undefined}>
        <form onSubmit={onSubmit} noValidate className="flex max-h-[calc(100svh-5rem)] min-w-0 flex-col gap-6">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <div className="-mx-1 flex max-h-[60svh] min-h-0 flex-col gap-4 overflow-y-auto px-1">
            {requiredNote && <RequiredFieldsNote />}
            <FieldGroup>{children}</FieldGroup>
            <FormError message={error?.message} requestId={error?.requestId} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <SubmitButton pending={pending} pendingLabel={pendingLabel}>
              {submitLabel}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
