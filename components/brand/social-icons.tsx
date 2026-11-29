import type { ComponentProps } from "react";

/*
 * Simple social platform glyphs, drawn on the 24px grid with the same 2px
 * rounded stroke as the Lucide icons (which no longer include brands).
 * Decorative: the surrounding element provides the accessible name.
 */

function Glyph(props: ComponentProps<"svg">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    />
  );
}

function Instagram(props: ComponentProps<"svg">) {
  return (
    <Glyph {...props}>
      <rect x="2" y="2" width="20" height="20" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <path d="M17.5 6.5h.01" />
    </Glyph>
  );
}

function TikTok(props: ComponentProps<"svg">) {
  return (
    <Glyph {...props}>
      <path d="M12.5 2v14.5a5.5 5.5 0 1 1-5.5-5.5" />
      <path d="M12.5 2c.5 3.9 3.6 6.7 8 7" />
    </Glyph>
  );
}

function Facebook(props: ComponentProps<"svg">) {
  return (
    <Glyph {...props}>
      <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
    </Glyph>
  );
}

/** Icon per platform label in `socialNavigation`. */
export const socialIcons = { Instagram, TikTok, Facebook };
