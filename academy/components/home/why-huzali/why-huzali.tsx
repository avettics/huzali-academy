import Image, { type StaticImageData } from "next/image";

import { Tick } from "@/components/layout/tick";
import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { ImageReveal } from "@/components/motion/image-reveal";
import { imageZoom, imageZoomGroup } from "@/components/motion/image-zoom";
import { Reveal } from "@/components/motion/reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { cn } from "@/lib/utils";
import eventGuestAddress from "@/public/academy/huzali-academy-event-guest-address.webp";
import teamMakeupSession from "@/public/academy/huzali-beauty-world-team-makeup-session.webp";

type Photo = {
  src: StaticImageData;
  alt: string;
  /** Crop focus within the frame. */
  position: string;
};

/*
 * Two Academy photographs, neither used elsewhere on the site: trainers at
 * work in the studio, then a guest addressing an Academy event.
 */
const photos: [Photo, Photo] = [
  {
    src: teamMakeupSession,
    alt: "Two Huzali trainers in Huzali Beauty World T-shirts apply eye makeup to a seated model in the studio.",
    position: "object-[50%_30%]",
  },
  {
    src: eventGuestAddress,
    alt: "A guest addresses a Huzali Academy event in front of a Huzali Beauty World banner.",
    position: "object-[38%_30%]",
  },
];

/* Huzali's progression, in order: exactly three stages, as approved. */
const progression = ["Learn", "Create", "Earn"];

/*
 * Why Huzali: why the Academy exists, on white, as an editorial spread
 * rather than another row of cards (the sections either side are cards).
 * The intro and one supporting sentence, then Learn → Create → Earn as one
 * straight row of ticks, beside a staggered pair of photographs (the
 * second set lower). From 1400px the text sets the height: the first
 * photograph starts level with the eyebrow and the second ends level with
 * the ticks, so both sides balance with no empty space. Narrower: the
 * text, then the pair in 4:5 frames.
 */
export function WhyHuzali() {
  return (
    <Section spacing="compact" aria-labelledby="why-huzali-title">
      <Container>
        <div className="grid gap-10 min-[1400px]:grid-cols-2 min-[1400px]:gap-16">
          <div className="flex flex-col gap-8">
            <div>
              <SectionIntro
                eyebrow="Why Huzali"
                title={
                  <>
                    More than beauty.{" "}
                    <span className="whitespace-nowrap">A pathway</span> to
                    independence.
                  </>
                }
                titleId="why-huzali-title"
                description="Equipping girls and young women with the skills and confidence to pursue meaningful opportunities."
              />
              <Reveal
                as="p"
                delay={2}
                className="mt-4 max-w-2xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg"
              >
                Through practical, hands-on training, every student turns her
                creativity into skills she can build on.
              </Reveal>
            </div>

            {/* Informational, not interactive: no hover, cursor or link. */}
            <Stagger
              as="ol"
              aria-label="Our pathway"
              className="flex flex-wrap items-center gap-x-5 gap-y-3 sm:gap-x-8"
            >
              {progression.map((step) => (
                <StaggerItem
                  as="li"
                  key={step}
                  className="flex items-center gap-2.5 sm:gap-3"
                >
                  <Tick className="sm:size-6" />
                  <span className="font-heading text-lg font-semibold tracking-tight text-foreground sm:text-2xl">
                    {step}
                  </span>
                </StaggerItem>
              ))}
            </Stagger>
          </div>

          <div className="grid grid-cols-2 items-start gap-4 sm:max-w-2xl min-[1400px]:h-full min-[1400px]:max-w-none">
            {photos.map((photo, index) => (
              <ImageReveal
                key={photo.alt}
                delay={index === 0 ? 0 : 2}
                className={cn(
                  imageZoomGroup,
                  "relative aspect-4/5 w-full overflow-hidden rounded-xl min-[1400px]:aspect-auto min-[1400px]:h-[calc(100%-3rem)]",
                  index === 1 && "mt-8 sm:mt-12",
                )}
              >
                <div className="absolute inset-0">
                  <Image
                    src={photo.src}
                    alt={photo.alt}
                    fill
                    sizes="(min-width: 1400px) 320px, 50vw"
                    className={cn("object-cover", photo.position, imageZoom)}
                  />
                </div>
              </ImageReveal>
            ))}
          </div>
        </div>
      </Container>
    </Section>
  );
}
