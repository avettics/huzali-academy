"use client";

import { BellIcon, CheckCheckIcon } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { attentionItems } from "@/lib/dashboard/attention";
import { useOverview } from "@/lib/dashboard/queries";

/*
 * What is waiting for this administrator (lib/dashboard/attention.ts),
 * refreshed every minute with the dashboard overview. Only parts the
 * administrator may see are counted. It reflects the current state, so there is nothing to mark read:
 * an item disappears once it has been handled.
 */
export function NotificationBell() {
  const { data } = useOverview();
  const items = attentionItems(data);
  const total = items.reduce((sum, item) => sum + item.count, 0);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={total ? `Notifications: ${total} waiting` : "Notifications"}
          />
        }
      >
        <BellIcon />
        {total > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-0 left-4.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums"
          >
            {total > 99 ? "99+" : total}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          {items.length === 0 ? (
            <div className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
              <CheckCheckIcon className="size-4" aria-hidden="true" />
              You’re all caught up.
            </div>
          ) : (
            items.map((item) => (
              <DropdownMenuItem key={item.key} render={<Link href={item.href} />}>
                <span className="min-w-6 font-semibold tabular-nums">{item.count}</span>
                <span>{item.count === 1 ? item.one : item.label}</span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
