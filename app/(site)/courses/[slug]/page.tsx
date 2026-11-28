import type { Metadata } from "next";
import { Suspense } from "react";

import { Container } from "@/components/layout/container";
import { PageHeaderFallback } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { courses, getCourse } from "@/lib/courses";

import {
  CourseContent,
  CourseHeader,
  MoreCourses,
  MoreCoursesFallback,
} from "./course-details";

/*
 * Course page template, one for every course: the shared Page Header (title
 * and the course's own summary), the course photograph beside About This
 * Course, Apply Now and What you'll learn, More courses, then the shared
 * Support & Apply CTA from the site layout. Fees, duration, schedules,
 * intakes and entry requirements are deliberately not shown; they belong to
 * the future Intakes feature.
 *
 * The page itself never reads `params`: it renders the URL-independent shell
 * (sections and the "More courses" heading) and the URL-specific parts
 * stream inside <Suspense>, as Partial Prefetching requires for instant
 * navigation. All six courses are still prerendered at build time.
 */

export function generateStaticParams() {
  return courses.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/courses/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const course = getCourse(slug);

  return course ? { title: course.title, description: course.summary } : {};
}

export default function CoursePage({ params }: PageProps<"/courses/[slug]">) {
  return (
    <>
      <Suspense fallback={<PageHeaderFallback />}>
        <CourseHeader params={params} />
      </Suspense>

      <Section
        spacing="compact"
        aria-labelledby="course-about-title"
        className="bg-background"
      >
        <Container>
          <Suspense fallback={<div className="min-h-96" aria-hidden="true" />}>
            <CourseContent params={params} />
          </Suspense>
        </Container>
      </Section>

      <Section
        spacing="compact"
        aria-labelledby="more-courses-title"
        className="bg-surface-alt"
      >
        <Container>
          <h2
            id="more-courses-title"
            className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl"
          >
            More courses
          </h2>

          <Suspense fallback={<MoreCoursesFallback />}>
            <MoreCourses params={params} />
          </Suspense>
        </Container>
      </Section>
    </>
  );
}
