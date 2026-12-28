/*
 * Huzali Academy's partners. Local content until a CMS source
 * replaces it; components consume the `Partner` shape only.
 *
 * Add an organisation only once the partnership and the use of its logo are
 * confirmed.
 */

export type PartnerLogo = {
  /**
   * A static import (e.g. `import logo from "@/public/partners/acme.svg"`)
   * or an absolute URL from a CMS. Static imports already carry width and
   * height.
   */
  src: string;
  /** Intrinsic size, used for the aspect ratio; display height is fixed. */
  width: number;
  height: number;
};

export type Partner = {
  name: string;
  logo: PartnerLogo;
  /** Describes the logo, e.g. "Acme Foundation logo". */
  alt: string;
  /** Verified partner website. Omit until confirmed: the logo is then not a link. */
  href?: string;
};

/** The partnerships page. */
export const partnershipsHref = "/partnerships";

/*
 * Confirmed partners, in display order. Names are as printed on the logos
 * the owner supplied (originals in assets/partners/); no descriptions or
 * websites until they are confirmed.
 */
export const partners: Partner[] = [
  {
    name: "The Mirror of Perspectives",
    logo: {
      src: "/partners/the-mirror-of-perspectives.webp",
      width: 176,
      height: 192,
    },
    alt: "The Mirror of Perspectives logo",
  },
  {
    name: "SUPERB",
    logo: { src: "/partners/superb.webp", width: 260, height: 192 },
    alt: "SUPERB logo",
  },
  {
    name: "Avettics",
    logo: { src: "/partners/avettics.webp", width: 240, height: 192 },
    alt: "Avettics logo",
  },
];
