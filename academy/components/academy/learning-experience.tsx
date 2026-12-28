import Image, { type StaticImageData } from "next/image";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { ImageReveal } from "@/components/motion/image-reveal";
import { imageZoom, imageZoomGroup } from "@/components/motion/image-zoom";
import { cn } from "@/lib/utils";
import brushDemonstrationPhoto from "@/public/academy/huzali-academy-instructor-brush-demonstration.jpeg";
import groupDemonstrationPhoto from "@/public/academy/huzali-academy-hand-swatch-demonstration.jpeg";
import guidedApplicationPhoto from "@/public/academy/huzali-academy-brow-shaping-lesson.jpeg";
import palettePracticePhoto from "@/public/academy/huzali-academy-eyeshadow-palette-practice.jpeg";
import handsOnPhoto from "@/public/academy/huzali-academy-hands-on-makeup-application.jpeg";
import mentorshipPhoto from "@/public/academy/huzali-academy-instructor-student-mentorship.jpeg";
import studentGroupPhoto from "@/public/academy/huzali-academy-student-group.jpeg";
import studentPortraitPhoto from "@/public/academy/huzali-academy-student-portrait-01.jpeg";
import studentPairPhoto from "@/public/academy/huzali-academy-student-duo-01.jpeg";
import studentPhoto from "@/public/academy/huzali-academy-student-smiling-portrait.jpeg";

type Photo = {
  src: StaticImageData;
  alt: string;
  /** Tailwind `object-*` position class for the crop. */
  position: string;
  sizes: string;
  /** Frame size and grid placement. */
  className: string;
};

/* `sizes` for each frame width (12-column grid from `md`, see `photos`). */
const leadSizes = "(min-width: 1440px) 902px, (min-width: 768px) 66vw, 100vw";
const lessonSizes = "(min-width: 1440px) 443px, (min-width: 768px) 33vw, 50vw";
const lastLessonSizes =
  "(min-width: 1440px) 443px, (min-width: 768px) 33vw, 100vw";
const portraitSizes =
  "(min-width: 1440px) 328px, (min-width: 768px) 25vw, 50vw";

const lessonClassName = "aspect-3/2 md:col-span-4";
const portraitClassName = "aspect-3/4 md:col-span-3";

/*
 * All of these photographs are approved for publication.
 *
 * In display order: the lessons, then the students. Every frame keeps its
 * photograph's own shape, so nothing important is cropped.
 *   1. Six 3:2 lesson photographs. From `md`: a lead two columns wide and two
 *      rows tall beside two others, then a row of three. Below `md`: the
 *      first and last full width, with the other four two by two.
 *   2. Four 3:4 student portraits: one row from `md`, two by two below.
 */
const photos: Photo[] = [
  {
    src: mentorshipPhoto,
    alt: "An instructor and a student share a smile as they work together during a lesson.",
    position: "object-[40%_50%]",
    sizes: leadSizes,
    className:
      "col-span-2 aspect-3/2 md:col-span-8 md:row-span-2 md:aspect-auto",
  },
  {
    src: groupDemonstrationPhoto,
    alt: "An instructor demonstrates a technique on the back of her hand while two students watch.",
    position: "object-center",
    sizes: lessonSizes,
    className: lessonClassName,
  },
  {
    src: palettePracticePhoto,
    alt: "A student sits for an eyeshadow application as an instructor works from a palette, with a mirror and makeup tools on the table.",
    position: "object-[35%_50%]",
    sizes: lessonSizes,
    className: lessonClassName,
  },
  {
    src: handsOnPhoto,
    alt: "A Huzali Academy instructor applies makeup to a student, who sits with her eyes closed.",
    position: "object-[45%_50%]",
    sizes: lessonSizes,
    className: lessonClassName,
  },
  {
    src: guidedApplicationPhoto,
    alt: "A student looks up as an instructor works on her brows, while another student watches closely.",
    position: "object-[40%_50%]",
    sizes: lessonSizes,
    className: lessonClassName,
  },
  {
    src: brushDemonstrationPhoto,
    alt: "An instructor holds up a makeup brush as she demonstrates to the students around her.",
    position: "object-[75%_50%]",
    sizes: lastLessonSizes,
    className: cn("col-span-2", lessonClassName),
  },
  {
    src: studentPortraitPhoto,
    alt: "A smiling student in a Huzali T-shirt and headscarf, wearing eye makeup.",
    position: "object-[50%_20%]",
    sizes: portraitSizes,
    className: portraitClassName,
  },
  {
    src: studentGroupPhoto,
    alt: "A group of students, several in Huzali T-shirts, gather together for a photograph outdoors.",
    position: "object-[50%_20%]",
    sizes: portraitSizes,
    className: portraitClassName,
  },
  {
    src: studentPhoto,
    alt: "A smiling student in a Huzali T-shirt and headscarf, wearing eye makeup, outdoors.",
    position: "object-[50%_30%]",
    sizes: portraitSizes,
    className: portraitClassName,
  },
  {
    src: studentPairPhoto,
    alt: "Two smiling students, one in a Huzali T-shirt, pose together outdoors wearing eye makeup.",
    position: "object-[50%_30%]",
    sizes: portraitSizes,
    className: portraitClassName,
  },
];

/*
 * The Learning Experience: a photography-led section on white, after the
 * cream Our Approach. The centred shared intro above a ten-photograph
 * gallery (see `photos`), 12px / 16px gaps, 8px corners, each
 * photograph with the shared ImageReveal and hover zoom. All load lazily
 * (well below the fold).
 */
export function LearningExperience() {
  return (
    <Section
      spacing="compact"
      aria-labelledby="learning-experience-title"
      className="bg-background"
    >
      <Container>
        <SectionIntro
          align="center"
          eyebrow="The Learning Experience"
          title="Learning by doing."
          titleId="learning-experience-title"
          description="At Huzali Academy, students develop their skills through practical lessons, guided demonstrations and opportunities to put what they learn into practice."
        />

        <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-12 md:gap-4 lg:mt-12">
          {photos.map((photo) => (
            <ImageReveal
              key={photo.alt}
              className={cn(
                imageZoomGroup,
                "relative w-full rounded-xl",
                photo.className,
              )}
            >
              <div className="absolute inset-0">
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  fill
                  sizes={photo.sizes}
                  className={cn("object-cover", photo.position, imageZoom)}
                />
              </div>
            </ImageReveal>
          ))}
        </div>
      </Container>
    </Section>
  );
}
