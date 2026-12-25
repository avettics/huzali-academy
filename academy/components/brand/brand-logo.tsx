import Image from "next/image";
import Link from "next/link";

import { cn } from "@/lib/utils";

/*
 * The official Huzali Academy logo (public/brand, prepared from
 * assets/brand/huzali_academy_logo.pdf without redrawing or recolouring).
 * Shown in the header only. The prepared WebP is served as it is (already
 * sized for about 2x density), with intrinsic dimensions so nothing shifts.
 */
const LOGO_RATIO = 712 / 637;

export const TAGLINE = "Learn · Heal · Empower";

/*
 * Header lockup: the logo alone on phones, tablets and small desktops (the
 * header has no room for more beside two actions); from `xl` the name and
 * tagline in real text beside it.
 */
export function BrandLockup({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn(
        "group inline-flex items-center gap-2.5 rounded-(--radius-control)",
        className,
      )}
    >
      <Image
        src="/brand/huzali-academy-logo-96w.webp"
        alt=""
        width={96}
        height={Math.round(96 * LOGO_RATIO)}
        unoptimized
        priority
        className="h-12 w-auto shrink-0"
      />
      {/* The link's name is its visible text (WCAG label in name). */}
      <span className="sr-only xl:hidden">Huzali Academy</span>
      <span className="hidden flex-col xl:flex">
        <span className="font-heading text-[19px] leading-none font-semibold tracking-[-0.01em] whitespace-nowrap text-foreground">
          Huzali Academy
        </span>
        <span className="mt-1 text-[11px] leading-none font-medium tracking-[0.08em] whitespace-nowrap text-muted-foreground">
          {TAGLINE}
        </span>
      </span>
    </Link>
  );
}
