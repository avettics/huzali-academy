import Image from "next/image";
import Link from "next/link";

import { cn } from "@/lib/utils";

/*
 * The official Huzali Academy logo (public/brand, prepared from
 * assets/brand/huzali_academy_logo.pdf without redrawing or recolouring).
 * The artwork is detailed, so small placements pair it with the name and
 * tagline set in real text rather than relying on the artwork's own small
 * lettering. The prepared WebP files are served as they are (already sized
 * for about 2x density), with intrinsic dimensions so nothing shifts.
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
      aria-label="Huzali Academy home"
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

/* The full logo at a size where its own name and tagline stay legible. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <Image
      src="/brand/huzali-academy-logo-192w.webp"
      alt="Huzali Academy: Learn, Heal, Empower"
      width={192}
      height={Math.round(192 * LOGO_RATIO)}
      unoptimized
      className={cn("h-28 w-auto", className)}
    />
  );
}
