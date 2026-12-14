"use client";

import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type SortableColumn = {
  getCanSort: () => boolean;
  getIsSorted: () => false | "asc" | "desc";
  toggleSorting: (desc?: boolean) => void;
};

/* A sortable column heading: a button that cycles ascending → descending; the <th> carries aria-sort. */
export function DataTableColumnHeader({
  column,
  title,
  className,
}: {
  column: SortableColumn;
  title: string;
  className?: string;
}) {
  if (!column.getCanSort()) return <span className={className}>{title}</span>;
  const sorted = column.getIsSorted();
  const Icon = sorted === "asc" ? ArrowUpIcon : sorted === "desc" ? ArrowDownIcon : ArrowUpDownIcon;
  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn("-ml-2.5 h-8 data-[sorted=false]:text-foreground", className)}
      data-sorted={sorted || "false"}
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      {title}
      <Icon className={cn(!sorted && "text-muted-foreground")} aria-hidden />
      <span className="sr-only">
        {sorted === "asc" ? ", sorted ascending" : sorted === "desc" ? ", sorted descending" : ", not sorted"}
      </span>
    </Button>
  );
}
