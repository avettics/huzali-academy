"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/*
 * Pages that end without the shared Apply / Support band: the Support page
 * (it is that call to action), form and task pages, and the legal notice.
 * A path hides the band on itself and everything below it. The header's
 * Support the Academy and Apply Now buttons stay on every page.
 */
const WITHOUT_CLOSING_CTA = [
  "/support",
  "/apply",
  "/admissions",
  "/contact",
  "/partnerships/become-a-partner",
  "/privacy-notice",
];

export function ClosingCtaGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const hidden = WITHOUT_CLOSING_CTA.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
  return hidden ? null : children;
}
