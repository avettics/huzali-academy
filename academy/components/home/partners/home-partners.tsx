import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { Reveal } from "@/components/motion/reveal";
import {
  displayedPartners,
  partnershipsHref,
  type Partner,
} from "@/lib/partners";

/*
 * Our Partners: a quiet credibility strip on a light neutral surface. One
 * restrained centred line (the section heading, in Manrope), a link to the
 * partnerships page, then the partner logos in equal tiles. The logos are
 * transparent artwork (their white backgrounds removed, colours untouched)
 * on one white surface in both themes, so every logo reads as its owner made
 * it: no nested rectangles, rings or filters.
 * With no confirmed partners the row falls back to placeholders (see
 * lib/partners.ts).
 */
export function HomePartners() {
  return (
    <Section
      aria-labelledby="home-partners-title"
      className="bg-muted py-10 sm:py-12 lg:py-14"
    >
      <Container>
        <Reveal className="text-center">
          <h2
            id="home-partners-title"
            className="text-base font-medium text-pretty text-muted-foreground sm:text-lg"
          >
            Creating opportunities through meaningful partnerships.
          </h2>
          <Link
            href={partnershipsHref}
            className="relative mt-3 inline-flex items-center gap-1.5 rounded-(--radius-control) text-sm font-semibold text-primary underline-offset-4 transition-colors after:absolute after:-inset-x-2 after:-inset-y-3 hover:text-primary-hover hover:underline"
          >
            Explore partnerships
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Reveal>

        {displayedPartners.length > 0 ? (
          <Reveal
            as="ul"
            delay={1}
            className="mt-8 flex flex-wrap items-stretch justify-center gap-4 sm:mt-10 sm:gap-6"
          >
            {displayedPartners.map((partner) => (
              <li key={partner.name} className="w-36 sm:w-44">
                <PartnerLogo partner={partner} />
              </li>
            ))}
          </Reveal>
        ) : null}
      </Container>
    </Section>
  );
}

/*
 * One tile per partner: a fixed white surface with equal padding, the logo
 * fitted inside the same inner box at its natural aspect ratio.
 */
function PartnerLogo({ partner }: { partner: Partner }) {
  const { logo, alt, href, name } = partner;

  const tile = (
    <span className="flex h-24 items-center justify-center rounded-xl bg-logo-surface px-4 py-3 sm:h-28">
      <Image
        src={logo.src}
        width={logo.width}
        height={logo.height}
        alt={alt}
        unoptimized
        className="h-full w-auto max-w-full object-contain"
      />
    </span>
  );

  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="block rounded-xl"
      title={name}
    >
      {tile}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : (
    tile
  );
}
