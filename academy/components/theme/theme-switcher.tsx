"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";

const THEMES = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: MonitorIcon },
] as const;

const subscribe = () => () => {};

/*
 * The stored choice is only known in the browser, so the server and the
 * first client render show no selection and the choice appears after
 * hydration: no mismatch. The applied theme itself is set on <html> before
 * first paint by next-themes, so there is no flash.
 */
function useThemeChoice() {
  const { theme, setTheme } = useTheme();
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const current = hydrated
    ? THEMES.find((option) => option.value === theme)
    : undefined;
  return { current, setTheme };
}

/*
 * Footer: one small bordered control holding Light / Dark / System as icon
 * buttons, the current one switched on. A radio group underneath, so
 * assistive tech hears one choice of three, Tab reaches it once and arrow
 * keys move between the options.
 */
export function ThemeSwitcher({ className }: { className?: string }) {
  const { current, setTheme } = useThemeChoice();

  return (
    <RadioGroup
      aria-label="Theme"
      value={current?.value ?? ""}
      onValueChange={(value) => setTheme(String(value))}
      className={cn(
        "flex w-auto items-center gap-0.5 rounded-full border border-input p-0.5",
        className,
      )}
    >
      {THEMES.map(({ value, label, icon: Icon }) => (
        <label
          key={value}
          title={label}
          className="flex size-6 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground has-data-checked:bg-primary/10 has-data-checked:text-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring"
        >
          {/*
           * Named in the server-rendered HTML: Base UI's radio is a span, so
           * the wrapping label only names it once hydrated.
           */}
          <RadioGroupItem
            value={value}
            aria-label={label}
            className="sr-only"
          />
          <Icon aria-hidden="true" className="size-3.5" />
        </label>
      ))}
    </RadioGroup>
  );
}
