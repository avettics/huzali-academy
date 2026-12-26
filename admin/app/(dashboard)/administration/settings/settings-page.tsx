"use client";

import { PencilIcon } from "lucide-react";
import { useState } from "react";

import { Page, PageHeader, PageSection } from "@/components/shared/page";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSettings } from "@/lib/administration/queries";
import {
  describeValue,
  SETTING_GROUPS,
  SETTING_INFO,
  type SettingEntry,
  type SettingInfo,
} from "@/lib/administration/settings";
import { unwrap } from "@/lib/api/client";
import { isApiError } from "@/lib/api/errors";
import { useAdminMutation } from "@/lib/query/mutations";
import { useAdminContext } from "@/providers/admin-providers";
import { RESOURCES } from "@/lib/query/keys";

/*
 * Operational settings: the choices the Academy makes without a code
 * change. Each is changed on its own, checked by the API against its rules,
 * and audited with its previous value.
 */
export function SettingsPage() {
  const settings = useSettings();

  return (
    <Page>
      <PageHeader
        title="Settings"
        description="Choices the Academy can change at any time. Every change is checked and recorded in the audit log."
      />
      {settings.isLoading ? (
        <LoadingState label="Loading settings" rows={5} />
      ) : settings.error ? (
        <ErrorState
          error={settings.error}
          action={
            <Button variant="outline" onClick={() => settings.refetch()}>
              Try again
            </Button>
          }
        />
      ) : (
        SETTING_GROUPS.map((group) => {
          const entries = (settings.data ?? []).filter((s) => SETTING_INFO[s.key]?.group === group.id);
          if (entries.length === 0) return null;
          return (
            <PageSection key={group.id} title={group.title} description={group.description}>
              <div className="divide-y rounded-lg border">
                {entries.map((entry) => (
                  <SettingRow key={entry.key} entry={entry} info={SETTING_INFO[entry.key]} />
                ))}
              </div>
            </PageSection>
          );
        })
      )}
    </Page>
  );
}

function SettingRow({ entry, info }: { entry: SettingEntry; info: SettingInfo }) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-medium">{info.label}</p>
          <p className="text-sm text-muted-foreground">{info.description}</p>
        </div>
        {!editing && (
          <div className="flex shrink-0 items-center gap-3">
            <span className="text-sm font-medium break-all">{describeValue(entry.key, entry.value)}</span>
            <Button variant="outline" size="sm" onClick={() => setEditing(true)} aria-label={`Change ${info.label}`}>
              <PencilIcon data-icon="inline-start" />
              Change
            </Button>
          </div>
        )}
      </div>
      {editing && <SettingForm entry={entry} info={info} onDone={() => setEditing(false)} />}
    </div>
  );
}

/* Draft values as the inputs hold them. */
type Draft = { text: string; unset: boolean; checked: boolean; choices: string[]; limit: string; window: string };

function initialDraft(entry: SettingEntry): Draft {
  const value = entry.value;
  const limit = (value ?? {}) as { limit?: number; windowMinutes?: number };
  return {
    text:
      typeof value === "string"
        ? value
        : typeof value === "number"
          ? String(entry.key.startsWith("support.") ? value / 100 : value)
          : Array.isArray(value) && value.every((v) => typeof v === "number")
            ? (value as number[]).map((v) => v / 100).join(", ")
            : "",
    unset: value === null,
    checked: value === true,
    choices: Array.isArray(value) ? (value as string[]) : [],
    limit: limit.limit ? String(limit.limit) : "",
    window: limit.windowMinutes ? String(limit.windowMinutes) : "",
  };
}

/* The value to send, or a message when the draft is incomplete. */
function draftValue(info: SettingInfo, draft: Draft): { value: unknown } | { problem: string } {
  const editor = info.editor;
  const integer = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);
  switch (editor.kind) {
    case "text":
    case "url": {
      const text = draft.text.trim();
      if (!text) return editor.nullable ? { value: null } : { problem: "Enter a value." };
      return { value: text };
    }
    case "integer": {
      if (editor.nullable && draft.unset) return { value: null };
      const n = integer(draft.text);
      if (n === null || n < editor.min || n > editor.max) {
        return { problem: `Enter a whole number from ${editor.min} to ${editor.max}.` };
      }
      return { value: n };
    }
    case "boolean":
      return { value: draft.checked };
    case "choices":
      if (editor.nullable && draft.choices.length === 0) return { value: null };
      return { value: editor.options.map((o) => o.value).filter((v) => draft.choices.includes(v)) };
    case "amount": {
      const n = integer(draft.text.replace(/,/g, ""));
      if (n === null || n < 1 || n > 150_000) return { problem: "Enter whole shillings from 1 to 150,000." };
      return { value: n * 100 };
    }
    case "amounts": {
      const parts = draft.text.split(/[\s,]+/).filter(Boolean);
      const values = parts.map((p) => integer(p));
      if (values.some((v) => v === null || v < 1 || v > 150_000)) {
        return { problem: "Enter whole shillings from 1 to 150,000, separated by commas." };
      }
      if (values.length > editor.max) return { problem: `Enter at most ${editor.max} amounts.` };
      return { value: (values as number[]).map((v) => v * 100) };
    }
    case "rateLimit": {
      const limit = integer(draft.limit);
      const window = integer(draft.window);
      if (!limit || limit > 10_000) return { problem: "Enter a limit from 1 to 10,000." };
      if (!window || window > 1440) return { problem: "Enter a window from 1 to 1,440 minutes." };
      return { value: { limit, windowMinutes: window } };
    }
  }
}

function SettingForm({ entry, info, onDone }: { entry: SettingEntry; info: SettingInfo; onDone: () => void }) {
  const { api } = useAdminContext();
  const [draft, setDraft] = useState<Draft>(() => initialDraft(entry));
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const id = `setting-${entry.key.replace(/\./g, "-")}`;

  const save = useAdminMutation({
    mutationFn: (value: unknown) =>
      unwrap(api.PUT("/v1/admin/settings/{key}", { params: { path: { key: entry.key } }, body: { value } })),
    invalidates: [RESOURCES.settings],
    success: `${info.label} updated.`,
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = draftValue(info, draft);
    if ("problem" in result) return setProblem(result.problem);
    setProblem(null);
    try {
      await save.mutateAsync(result.value);
      onDone();
    } catch (error) {
      const issues = isApiError(error) ? (error.details?.issues as unknown) : null;
      setProblem(
        Array.isArray(issues) && typeof issues[0] === "string"
          ? issues.join(" ")
          : error instanceof Error
            ? error.message
            : "The setting couldn't be saved.",
      );
    }
  }

  const editor = info.editor;
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg bg-muted/40 p-4" noValidate>
      {(editor.kind === "text" || editor.kind === "url") && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id}>{info.label}</Label>
          <Input
            id={id}
            type={editor.kind === "url" ? "url" : "text"}
            value={draft.text}
            placeholder={editor.placeholder}
            maxLength={editor.kind === "text" ? editor.maxLength : 500}
            onChange={(e) => set({ text: e.target.value })}
            aria-invalid={problem ? true : undefined}
          />
          {editor.nullable && <p className="text-xs text-muted-foreground">Leave empty to clear it.</p>}
        </div>
      )}
      {editor.kind === "integer" && (
        <div className="flex flex-col gap-2">
          {editor.nullable && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={draft.unset} onCheckedChange={(checked) => set({ unset: checked === true })} />
              {editor.nullable.label}
            </label>
          )}
          {!draft.unset || !editor.nullable ? (
            <div className="flex items-center gap-2">
              <Label htmlFor={id} className="sr-only">
                {info.label}
              </Label>
              <Input
                id={id}
                inputMode="numeric"
                className="w-32"
                value={draft.text}
                onChange={(e) => set({ text: e.target.value })}
                aria-invalid={problem ? true : undefined}
              />
              <span className="text-sm text-muted-foreground">{editor.unit}</span>
            </div>
          ) : null}
        </div>
      )}
      {(editor.kind === "amount" || editor.kind === "amounts") && (
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">KES</span>
          <Label htmlFor={id} className="sr-only">
            {info.label}
          </Label>
          <Input
            id={id}
            inputMode={editor.kind === "amount" ? "numeric" : "text"}
            className={editor.kind === "amount" ? "w-32" : "w-72"}
            placeholder={editor.kind === "amounts" ? "500, 1000, 2500, 5000" : undefined}
            value={draft.text}
            onChange={(e) => set({ text: e.target.value })}
            aria-invalid={problem ? true : undefined}
          />
        </div>
      )}
      {editor.kind === "boolean" && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={draft.checked} onCheckedChange={(checked) => set({ checked: checked === true })} />
          {editor.on}
        </label>
      )}
      {editor.kind === "choices" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{info.label}</legend>
          {editor.options.map((option) => (
            <label key={option.value} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={draft.choices.includes(option.value)}
                onCheckedChange={(checked) =>
                  set({
                    choices:
                      checked === true
                        ? [...draft.choices, option.value]
                        : draft.choices.filter((v) => v !== option.value),
                  })
                }
              />
              {option.label}
            </label>
          ))}
          {editor.nullable && draft.choices.length === 0 && (
            <p className="text-xs text-muted-foreground">None chosen: {editor.nullable.label.toLowerCase()}.</p>
          )}
        </fieldset>
      )}
      {editor.kind === "rateLimit" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Label htmlFor={`${id}-limit`} className="sr-only">
            Limit
          </Label>
          <Input
            id={`${id}-limit`}
            inputMode="numeric"
            className="w-24"
            value={draft.limit}
            onChange={(e) => set({ limit: e.target.value })}
          />
          <span>per</span>
          <Label htmlFor={`${id}-window`} className="sr-only">
            Window in minutes
          </Label>
          <Input
            id={`${id}-window`}
            inputMode="numeric"
            className="w-24"
            value={draft.window}
            onChange={(e) => set({ window: e.target.value })}
          />
          <span>minutes</span>
        </div>
      )}
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
