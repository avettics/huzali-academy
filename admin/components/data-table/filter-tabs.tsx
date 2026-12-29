"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/*
 * Tabs that filter the list below them. The list is the tabs' panel, so
 * assistive technology ties the chosen tab to what it changed. Scrolls
 * sideways on phones when the labels don't fit.
 */
export function FilterTabs<T extends string>({
  label,
  value,
  onValueChange,
  options,
  className,
  children,
}: {
  label: string;
  value: T;
  onValueChange: (value: T) => void;
  options: readonly { value: T; label: React.ReactNode }[];
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Tabs value={value} onValueChange={(next) => onValueChange(next as T)} className={cn("gap-6", className)}>
      <TabsList aria-label={label} className="max-w-full justify-start overflow-x-auto">
        {options.map((option) => (
          <TabsTrigger key={option.value} value={option.value}>
            {option.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={value} className="min-w-0">
        {children}
      </TabsContent>
    </Tabs>
  );
}
