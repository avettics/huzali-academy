import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, ImageIcon } from "lucide-react";

import {
  CourseGrid,
  courseGridClassName,
} from "@/components/courses/course-grid";
import {
  PageHeader,
  type PageHeaderArtwork,
} from "@/components/layout/page-header";
import { navigationAction } from "@/components/layout/navigation";
import { SectionIntro } from "@/components/layout/section-intro";
import { ImageReveal } from "@/components/motion/image-reveal";
import { imageZoom, imageZoomGroup } from "@/components/motion/image-zoom";
import { Reveal } from "@/components/motion/reveal";
import { buttonVariants } from "@/components/ui/button";
import { courses, getCourse, type Course } from "@/lib/courses";
import { cn } from "@/lib/utils";

/*
 * URL-specific parts of the course page. Each awaits `params` inside the
 * page's <Suspense> boundaries, so the route's shared App Shell stays
 * independent of the URL and navigations remain instant.
 */

type CourseParams = Pick<PageProps<"/courses/[slug]">, "params">;

/*
 * Beauty line-art per course, keyed by canonical slug. A course without an
 * entry (e.g. one added later) falls back to the mixed "beauty" set.
 */
const courseArtwork: Record<string, PageHeaderArtwork> = {
  "makeup-artistry": "makeup",
  "hair-styling": "hair",
  "nail-technology": "nails",
  "lash-artistry": "lashes",
  skincare: "skincare",
  "massage-therapy": "massage",
};

async function findCourse(params: CourseParams["params"]) {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course) notFound();

  return course;
}

/* The shared Page Header, filled from the course's canonical data. */
export async function CourseHeader({ params }: CourseParams) {
  const course = await findCourse(params);

  return (
    <PageHeader
      eyebrow="Huzali Beauty Academy / Courses"
      title={course.title}
      description={course.summary}
      artwork={courseArtwork[course.slug] ?? "beauty"}
    />
  );
}

/* The photograph's frame, shared with the "to be added" area. */
const photoFrame = "aspect-4/3 w-full rounded-xl sm:aspect-16/10 lg:aspect-4/5";

/*
 * The course photograph (left from `lg`, first when stacked), or a neutral
 * area until an approved photograph of this discipline exists.
 */
function CoursePhoto({ photo }: { photo: Course["photo"] }) {
  if (!photo) {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-3 bg-muted p-6 text-center",
          photoFrame,
        )}
      >
        <ImageIcon
          className="size-6 text-muted-foreground"
          aria-hidden="true"
        />
        <p className="text-sm text-muted-foreground">
          Course photo to be added
        </p>
      </div>
    );
  }

  return (
    <ImageReveal className={cn(imageZoomGroup, "relative", photoFrame)}>
      <div className="absolute inset-0">
        <Image
          src={photo.src}
          alt={photo.alt}
          fill
          loading="eager"
          fetchPriority="high"
          // A 3:2 photograph cropped to the frame's height, so it is wider
          // than the frame itself.
          sizes="(min-width: 1440px) 1140px, (min-width: 1024px) 76vw, 113vw"
          className={cn("object-cover", photo.position, imageZoom)}
        />
      </div>
    </ImageReveal>
  );
}

/*
 * The main content: the course photograph beside the course information
 * (about 45 / 55 from `lg`, top-aligned; stacked below, photograph first).
 * The information column reads: About This Course, Apply Now, a rule, then
 * What you'll learn as a vertical checklist of the six approved areas.
 *
 * Apply Now goes to the `/apply` page, which says online applications are
 * not open yet; point it at the course's intake once Intakes exists.
 */
export async function CourseContent({ params }: CourseParams) {
  const { about, learningPoints, photo } = await findCourse(params);

  return (
    <div className="grid gap-y-10 lg:grid-cols-[minmax(0,9fr)_minmax(0,11fr)] lg:items-start lg:gap-x-12 xl:gap-x-16">
      <CoursePhoto photo={photo} />

      <div>
        <SectionIntro
          eyebrow="About This Course"
          title={about.title}
          titleId="course-about-title"
          description={about.text}
        />

        <Reveal delay={2} className="mt-8">
          <Link
            href={navigationAction.href}
            className={cn(
              buttonVariants({ size: "cta", className: "w-full sm:w-auto" }),
            )}
          >
            Apply Now
            <ArrowRight aria-hidden="true" />
          </Link>
        </Reveal>

        <hr className="my-10 border-border" />

        <h2
          id="course-learning-title"
          className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl"
        >
          What you’ll learn.
        </h2>

        <Reveal as="ul" delay={1} className="mt-6 space-y-4">
          {learningPoints.map((point) => (
            <li key={point} className="flex items-start gap-3">
              {/* Centred on the first line of text. */}
              <span className="flex h-[1.625em] shrink-0 items-center text-base sm:text-lg">
                <Check className="size-5 text-primary" aria-hidden="true" />
              </span>
              <span className="text-base leading-relaxed text-pretty text-foreground sm:text-lg">
                {point}
              </span>
            </li>
          ))}
        </Reveal>
      </div>
    </div>
  );
}

export async function MoreCourses({ params }: CourseParams) {
  const { slug } = await params;
  const otherCourses = courses.filter((item) => item.slug !== slug);

  return <CourseGrid courses={otherCourses} className="mt-8" />;
}

export function MoreCoursesFallback() {
  return (
    <ul className={cn(courseGridClassName, "mt-8")} aria-hidden="true">
      {Array.from({ length: courses.length - 1 }, (_, index) => (
        <li key={index} className="aspect-4/3 rounded-xl bg-primary/8" />
      ))}
    </ul>
  );
}
