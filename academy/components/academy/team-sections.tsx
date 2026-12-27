import Image, { type StaticImageData } from "next/image";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { imageZoom, imageZoomGroup } from "@/components/motion/image-zoom";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { cn } from "@/lib/utils";
import apolloNduati from "@/public/academy/huzali-academy-co-founder-apollo-nduati.webp";
import euniceKakuvi from "@/public/academy/huzali-academy-director-eunice-kakuvi-muthama.webp";
import husnaZaid from "@/public/academy/huzali-academy-founder-husna-zaid.webp";
import husnaHamid from "@/public/academy/huzali-academy-head-of-communications-husna-hamid.webp";
import maryWamaitha from "@/public/academy/huzali-academy-makeup-trainer-mary-wamaitha-wainaina.webp";
import fredrickNgaNga from "@/public/academy/huzali-academy-wig-stylist-fredrick-nganga-gitau.webp";

/*
 * Our Team (/academy/our-team): one grid for everyone, leadership,
 * management, communications and trainers alike. Only confirmed people
 * are listed; never add a name, title or photograph that has not been
 * confirmed.
 */

type Profile = {
  id: string;
  name: string;
  /** Title or role. */
  detail: string;
  portrait: StaticImageData;
  /*
   * "studio": a full-length studio portrait (2:3), cropped in to head and
   * shoulders. "close": already a head-and-shoulders portrait, shown whole.
   */
  framing: "studio" | "close";
};

const team: Profile[] = [
  {
    id: "husna-zaid",
    name: "Husna Zaid",
    detail: "Founder",
    portrait: husnaZaid,
    framing: "studio",
  },
  {
    id: "apollo-nduati",
    name: "Apollo Nduati",
    detail: "Co-Founder",
    portrait: apolloNduati,
    framing: "close",
  },
  {
    id: "eunice-kakuvi",
    name: "Eunice Kakuvi Muthama",
    detail: "Director",
    portrait: euniceKakuvi,
    framing: "studio",
  },
  {
    id: "husna-hamid",
    name: "Husna Hamid",
    detail: "Head of Communications",
    portrait: husnaHamid,
    framing: "close",
  },
  {
    id: "mary-wamaitha",
    name: "Mary Wamaitha",
    detail: "Makeup Trainer",
    portrait: maryWamaitha,
    framing: "studio",
  },
  {
    id: "fredrick-nganga",
    name: "Fredrick NgaNga",
    detail: "Wig Stylist",
    portrait: fredrickNgaNga,
    framing: "studio",
  },
];

/*
 * Our Team: on white, equal portrait cards, centred. Two columns on phones
 * and tablets, three from `lg`.
 */
export function TeamMembers() {
  return (
    <Section
      spacing="compact"
      aria-labelledby="team-title"
      className="bg-background"
    >
      <Container>
        <SectionIntro
          align="center"
          eyebrow="Our Team"
          title="The people who bring Huzali to life."
          titleId="team-title"
          description="Meet the leaders, communicators and trainers whose vision, dedication and expertise help shape Huzali Academy."
        />

        <ProfileGrid profiles={team} />
      </Container>
    </Section>
  );
}

/*
 * People cards: a 4:5 portrait, then name and title. Studio portraits use
 * the same crop as on Our Story; every portrait takes the shared hover
 * zoom. A centred wrapping row (the Leadership card style), so the cards
 * stay balanced at one size. Not interactive.
 */
function ProfileGrid({ profiles }: { profiles: Profile[] }) {
  return (
    <Stagger
      as="ul"
      className="mx-auto mt-10 flex max-w-2xl flex-wrap justify-center gap-x-4 gap-y-8 sm:gap-x-6 lg:mt-12 lg:max-w-4xl lg:gap-x-8"
    >
      {profiles.map(({ id, name, detail, portrait, framing }) => (
        <StaggerItem
          as="li"
          key={id}
          className="basis-[calc(50%-0.5rem)] text-center sm:basis-[calc(50%-0.75rem)] lg:basis-[calc(33.333%-1.334rem)]"
        >
          <div
            className={cn(
              imageZoomGroup,
              "relative aspect-4/5 overflow-hidden rounded-xl bg-muted",
            )}
          >
            <div
              className={cn(
                "absolute inset-0",
                framing === "studio" && "origin-[50%_28%] scale-125",
              )}
            >
              <Image
                src={portrait}
                alt={`Portrait of ${name}`}
                fill
                // The first content below the Page Header.
                loading="eager"
                // Includes the 1.25 studio crop, so the zoomed file stays sharp.
                sizes="(min-width: 1024px) 360px, (min-width: 720px) 410px, 60vw"
                className={cn(
                  "object-cover",
                  framing === "studio" ? "object-[50%_20%]" : "object-top",
                  imageZoom,
                )}
              />
            </div>
          </div>
          <h3 className="mt-4 font-heading text-base font-semibold tracking-tight text-balance text-foreground sm:text-xl">
            {name}
          </h3>
          <p className="mt-1 text-sm text-balance text-muted-foreground">
            {detail}
          </p>
        </StaggerItem>
      ))}
    </Stagger>
  );
}
