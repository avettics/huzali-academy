import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { Tick } from "@/components/layout/tick";
import {
  CourseGrid,
  courseGridClassName,
} from "@/components/courses/course-grid";
import {
  PageHeader,
  type PageHeaderArtwork,
} from "@/components/layout/page-header";
import { navigationAction } from "@/components/layout/navigation";
import { ArtworkPattern } from "@/components/layout/page-header-artwork";
import { SectionIntro } from "@/components/layout/section-intro";
import { JsonLd } from "@/components/seo/json-ld";
import { Reveal } from "@/components/motion/reveal";
import { buttonVariants } from "@/components/ui/button";
import { courses, getCourse } from "@/lib/courses";
import { siteName, siteUrl } from "@/lib/site";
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
      title={course.title}
      description={course.tagline}
      artwork={courseArtwork[course.slug] ?? "beauty"}
    />
  );
}

/*
 * The course's panel: a wallpaper of its own tools in the Page Header's
 * line art and surface. Not shown on phones; a short band on tablets; from
 * `lg` it runs the full height of the course information beside it.
 * Decorative.
 */
function CoursePanel({ slug }: { slug: string }) {
  return (
    <div
      aria-hidden="true"
      className="relative hidden overflow-hidden rounded-xl bg-surface-alt sm:block sm:h-64 lg:h-full"
    >
      <ArtworkPattern artwork={courseArtwork[slug] ?? "beauty"} />
    </div>
  );
}

/*
 * The main content: the course panel beside the course information
 * (about 45 / 55 from `lg`, equal heights; stacked below, panel first).
 * The information column reads: About This Course, Apply Now, a rule, then
 * What you'll learn as a vertical checklist of the six approved areas.
 *
 * Apply Now goes to the Admissions page, which lists the open intakes.
 */
export async function CourseContent({ params }: CourseParams) {
  const { slug, title, summary, about, learningPoints } =
    await findCourse(params);

  return (
    <div className="grid gap-y-10 lg:grid-cols-[minmax(0,9fr)_minmax(0,11fr)] lg:gap-x-12 xl:gap-x-16">
      <JsonLd
        data={{
          "@type": "Course",
          name: title,
          description: summary,
          url: `${siteUrl}/courses/${slug}`,
          provider: {
            "@type": "EducationalOrganization",
            name: siteName,
            url: siteUrl,
          },
        }}
      />
      <CoursePanel slug={slug} />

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
                <Tick />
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
        <li key={index} className="aspect-square rounded-xl bg-primary/8" />
      ))}
    </ul>
  );
}
