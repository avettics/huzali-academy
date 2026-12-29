import { zodResolver } from "@hookform/resolvers/zod";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { applyApiErrors } from "@/components/forms/api-errors";
import { ConfirmDialog } from "@/components/forms/confirm-dialog";
import { FormField } from "@/components/forms/form-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { useIdempotencyKey } from "@/hooks/use-idempotency-key";
import { useServerForm } from "@/hooks/use-server-form";
import { ApiError } from "@/lib/api/errors";

const schema = z.object({ displayName: z.string().min(1, "Enter a name.") });

function FixtureForm({ onValid }: { onValid: (v: z.infer<typeof schema>) => void }) {
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { displayName: "" } });
  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate>
      <FormField
        control={form.control}
        name="displayName"
        label="Name"
        description="As it should appear to other administrators."
        required
        render={(field, aria) => <Input {...field} {...aria} />}
      />
      <SubmitButton pending={form.formState.isSubmitting}>Save</SubmitButton>
    </form>
  );
}

describe("FormField", () => {
  it("labels the input, marks it required and links the description", () => {
    render(<FixtureForm onValid={vi.fn()} />);
    const input = screen.getByLabelText(/Name/);
    expect(input.getAttribute("aria-required")).toBe("true");
    expect(input.getAttribute("aria-invalid")).toBe("false");
    const describedBy = input.getAttribute("aria-describedby")!;
    expect(document.getElementById(describedBy)?.textContent).toMatch(/other administrators/);
  });

  it("shows validation errors on the field and links them for screen readers", async () => {
    const onValid = vi.fn();
    render(<FixtureForm onValid={onValid} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Enter a name.");
    const input = screen.getByLabelText(/Name/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toContain(alert.id);
    expect(onValid).not.toHaveBeenCalled();
  });
});

describe("SubmitButton", () => {
  it("is disabled while submitting", () => {
    render(
      <SubmitButton pending pendingLabel="Saving…">
        Save
      </SubmitButton>,
    );
    const button = screen.getByRole("button", { name: /Saving/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

describe("applyApiErrors", () => {
  it("puts API issues on matching fields and returns nothing else when all matched", () => {
    const setError = vi.fn();
    const error = new ApiError({
      status: 400,
      code: "validation_failed",
      message: "The request is invalid.",
      details: { issues: [{ path: "displayName", message: "Too long." }] },
    });
    expect(applyApiErrors(error, setError, ["displayName"])).toBeNull();
    expect(setError).toHaveBeenCalledWith(
      "displayName",
      { type: "server", message: "Too long." },
      { shouldFocus: true },
    );
  });

  it("returns a form-level message for unmatched issues and non-validation errors", () => {
    const setError = vi.fn();
    const conflict = new ApiError({ status: 409, code: "conflict", message: "Already decided.", requestId: "r1" });
    expect(applyApiErrors(conflict, setError, ["displayName"])).toEqual({
      message: "Already decided.",
      requestId: "r1",
    });
    expect(applyApiErrors(new Error("x"), setError, [])).toEqual({ message: "Something went wrong. Try again." });
  });
});

describe("ConfirmDialog", () => {
  it("stays open and shows the error when the decision fails, and closes on success", async () => {
    const onOpenChange = vi.fn();
    const onConfirm = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError({ status: 409, code: "conflict", message: "This payment was already reviewed.", requestId: "r2" }),
      )
      .mockResolvedValueOnce(undefined);
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Verify payment?"
        description="Confirm that this payment was received."
        confirmLabel="Verify payment"
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByRole("alertdialog", { name: "Verify payment?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Verify payment" }));
    expect(await screen.findByText("This payment was already reviewed.")).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByRole("button", { name: "Verify payment" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });
});

describe("useIdempotencyKey", () => {
  it("keeps one key across re-renders (retries) and issues a new one only on reset", () => {
    const { result, rerender } = renderHook(() => useIdempotencyKey());
    const first = result.current.key;
    rerender();
    expect(result.current.key).toBe(first);
    act(() => result.current.reset());
    expect(result.current.key).not.toBe(first);
    expect(result.current.key).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("sending once", () => {
  /* An action that stays pending until told to finish. */
  function pending() {
    let finish = () => {};
    const action = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    return { action, finish: () => finish() };
  }

  it("a form submitted twice at once sends one request, and can be sent again afterwards", async () => {
    const { action, finish } = pending();
    const { result } = renderHook(() => {
      const form = useForm({ defaultValues: { displayName: "A" } });
      return useServerForm(form, ["displayName"]);
    });
    await act(async () => {
      void result.current.submit(action)();
      void result.current.submit(action)();
    });
    expect(action).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await act(async () => void result.current.submit(action)());
    expect(action).toHaveBeenCalledTimes(2);
  });

  it("a confirmation clicked twice sends one decision", async () => {
    const { action, finish } = pending();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Suspend?"
        description="Fixture"
        confirmLabel="Suspend"
        onConfirm={action}
      />,
    );
    const button = screen.getByRole("button", { name: "Suspend" });
    act(() => {
      button.click();
      button.click();
    });
    expect(action).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
