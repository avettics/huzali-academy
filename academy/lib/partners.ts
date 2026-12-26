/*
 * Huzali Academy's partners. Local content until a CMS source
 * replaces it; components consume the `Partner` shape only.
 *
 * Add an organisation only once the partnership and the use of its logo are
 * confirmed. While the list is empty, the homepage shows six temporary
 * placeholder logos.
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

/*
 * TEMPORARY PLACEHOLDERS, shown on the live site by the owner's decision
 * (2026-11-28) until real partners were confirmed. Kept as the fallback for
 * an empty list; not shown while `partners` has entries. Not partners: six copies
 * of one neutral placeholder mark. They stop showing as soon as `partners`
 * has an entry. Remove this block and `public/partners/placeholder-logo.svg`
 * once real partners are added.
 */
const placeholderPartners: Partner[] = Array.from(
  { length: 6 },
  (_, index) => ({
    name: `Placeholder ${index + 1}`,
    logo: { src: "/partners/placeholder-logo.svg", width: 128, height: 40 },
    alt: "Partner logo placeholder",
  }),
);

/** The partners the homepage shows: confirmed ones, or the placeholders. */
export const displayedPartners: Partner[] =
  partners.length > 0 ? partners : placeholderPartners;
