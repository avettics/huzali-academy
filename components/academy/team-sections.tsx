import Image, { type StaticImageData } from "next/image";
import { UserRound } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { imageZoom, imageZoomGroup } from "@/components/motion/image-zoom";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { courses } from "@/lib/courses";
import { developmentPreview } from "@/lib/publication";
import { cn } from "@/lib/utils";
import euniceKakuviMuthama from "@/public/academy/huzali-academy-director-eunice-kakuvi-muthama.jpeg";
import husnaZaid from "@/public/academy/huzali-academy-founder-husna-zaid.jpeg";

/*
 * The two sections of Our Team (/academy/our-team): the leadership team,
 * then instructors and trainers (one category).
 *
 * The lists below hold every position. Production renders only profiles
 * with `confirmed: true`; development also renders the rest, labelled as
 * placeholders, so the full layout can be reviewed. To publish someone,
 * enter their confirmed name, title and portrait and set the flag. Never
 * confirm a temporary label, or add a name, title, qualification or
 * photograph that has not been confirmed.
 */

type Profile = {
  id: string;
  /** The confirmed name; a temporary label until then. */
  name: string;
  /** Title (leadership) or course (trainers). */
  detail: string;
  /** Approved portrait; without one the card shows a neutral area. */
  portrait?: StaticImageData;
  /** A real, confirmed person. Unconfirmed profiles never go live. */
  confirmed: boolean;
};

const number = (index: number) => String(index + 1).padStart(2, "0");

const leaders: Profile[] = [
  {
    id: "husna-zaid",
    name: "Husna Zaid",
    detail: "Founder",
    portrait: husnaZaid,
    confirmed: true,
  },
  {
    id: "eunice-kakuvi-muthama",
    name: "Eunice Kakuvi Muthama",
    detail: "Director",
    portrait: euniceKakuviMuthama,
    confirmed: true,
  },
  {
    id: "leadership-03",
    name: "Leadership Member 03",
    detail: "Details to be confirmed",
    confirmed: false,
  },
  {
    id: "leadership-04",
    name: "Leadership Member 04",
    detail: "Details to be confirmed",
    confirmed: false,
  },
];

/* One trainer per course, named and ordered as on the homepage. */
const trainers: Profile[] = courses.map((course, index) => ({
  id: course.slug,
  name: `Trainer ${number(index)}`,
  detail: course.title,
  confirmed: false,
}));

const visible = (profiles: Profile[]) =>
  profiles.filter((profile) => profile.confirmed || developmentPreview);

const visibleLeaders = visible(leaders);
const visibleTrainers = visible(trainers);

/*
 * Leadership Team: on white, equal portrait cards, centred. Two columns on
 * phones and tablets, four from `lg`; with only the two confirmed leaders,
 * a centred pair. Without a trainer section below, the shared CTA (also
 * white) follows directly, so the bottom padding is dropped to avoid a
 * doubled gap.
 */
export function TeamLeadership() {
  return (
    <Section
      spacing="compact"
      aria-labelledby="team-leadership-title"
      className={cn(
        "bg-background",
        visibleTrainers.length === 0 && "pb-0 sm:pb-0 lg:pb-0",
      )}
    >
      <Container>
        <SectionIntro
          align="center"
          eyebrow="Our Leadership"
          title="The vision behind Huzali."
          titleId="team-leadership-title"
          description="Meet the people whose vision, dedication and leadership help shape Huzali Beauty Academy."
        />

        <ProfileGrid
          profiles={visibleLeaders}
          className="max-w-2xl lg:max-w-none lg:gap-x-8"
          itemClassName="lg:basis-[calc(25%-1.5rem)]"
          nameClassName="text-base sm:text-xl"
          emptyPortraitClassName="bg-muted"
        />
      </Container>
    </Section>
  );
}

/*
 * Instructors & Trainers: one compact card per course on soft lilac. Two
 * columns on phones and tablets, three from `lg`, in a narrower grid than
 * Leadership so the cards are smaller. Not rendered while there is no one
 * to show (in production, until a trainer is confirmed).
 */
export function TeamInstructorsAndTrainers() {
  if (visibleTrainers.length === 0) {
    return null;
  }

  return (
    <Section
      spacing="compact"
      aria-labelledby="team-trainers-title"
      className="bg-surface-alt"
    >
      <Container>
        <SectionIntro
          align="center"
          eyebrow="Our Instructors & Trainers"
          title="The people who bring learning to life."
          titleId="team-trainers-title"
          description="Meet the instructors who guide practical learning, share their expertise and help students develop confidence in their skills."
        />

        <ProfileGrid
          profiles={visibleTrainers}
          className="max-w-xl lg:max-w-3xl"
          itemClassName="lg:basis-[calc(33.333%-1rem)]"
          nameClassName="text-base sm:text-lg"
          emptyPortraitClassName="bg-card ring-1 ring-border"
        />
      </Container>
    </Section>
  );
}

/*
 * People cards: a 4:5 portrait, then name and title. A portrait takes the
 * shared hover zoom, with the same studio crop as on Our Story; without one
 * the area is neutral, and says so when the profile is a placeholder. A
 * centred wrapping row, so any number of profiles stays balanced at the
 * same card size. Not interactive.
 */
function ProfileGrid({
  profiles,
  className,
  itemClassName,
  nameClassName,
  emptyPortraitClassName,
}: {
  profiles: Profile[];
  className: string;
  itemClassName: string;
  nameClassName: string;
  emptyPortraitClassName: string;
}) {
  return (
    <Stagger
      as="ul"
      className={cn(
        "mx-auto mt-10 flex flex-wrap justify-center gap-x-4 gap-y-8 sm:gap-x-6 lg:mt-12",
        className,
      )}
    >
      {profiles.map(({ id, name, detail, portrait, confirmed }) => (
        <StaggerItem
          as="li"
          key={id}
          className={cn(
            "basis-[calc(50%-0.5rem)] text-center sm:basis-[calc(50%-0.75rem)]",
            itemClassName,
          )}
        >
          {portrait ? (
            <div
              className={cn(
                imageZoomGroup,
                "relative aspect-4/5 overflow-hidden rounded-xl",
              )}
            >
              <div className="absolute inset-0 origin-[50%_28%] scale-125">
                <Image
                  src={portrait}
                  alt={`Portrait of ${name}`}
                  fill
                  // The first content below the Page Header.
                  loading="eager"
                  // Includes the 1.25 crop, so the zoomed file stays sharp.
                  sizes="(min-width: 1440px) 395px, (min-width: 1024px) 28vw, (min-width: 720px) 410px, 60vw"
                  className={cn("object-cover object-[50%_20%]", imageZoom)}
                />
              </div>
            </div>
          ) : (
            <div
              className={cn(
                "flex aspect-4/5 flex-col items-center justify-center gap-3 rounded-xl",
                emptyPortraitClassName,
              )}
            >
              <UserRound
                className="size-10 text-muted-foreground/60"
                strokeWidth={1.25}
                aria-hidden="true"
              />
              {confirmed ? null : (
                <p className="text-xs font-medium text-muted-foreground">
                  Placeholder
                </p>
              )}
            </div>
          )}
          <h3
            className={cn(
              "mt-4 font-heading font-semibold tracking-tight text-balance text-foreground",
              nameClassName,
            )}
          >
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
