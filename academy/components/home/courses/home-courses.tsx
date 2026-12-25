import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Container } from "@/components/layout/container";
import { Section } from "@/components/layout/section";
import { SectionIntro } from "@/components/layout/section-intro";
import { Reveal } from "@/components/motion/reveal";
import { Stagger, StaggerItem } from "@/components/motion/stagger";
import { CourseIcon } from "@/components/courses/course-icon";
import { FeatureCard } from "@/components/layout/feature-card";
import { buttonVariants } from "@/components/ui/button";
import {
  courses,
  coursesIntro,
  coursesTitle,
  coursesIndexHref,
} from "@/lib/courses";
import { cn } from "@/lib/utils";

/*
 * Courses: compact course discovery on the alternate section surface.
 * Centered intro, a 3/2/1-column grid of icon course cards (each a link to
 * its course page; six courses fill two rows of three, three of two, or one
 * column), then "View All Courses" in the shared secondary button.
 */
export function HomeCourses() {
  return (
    <Section
      spacing="compact"
      aria-labelledby="home-courses-title"
      className="bg-surface-alt"
    >
      <Container>
        <SectionIntro
          align="center"
          eyebrow="Courses"
          title={coursesTitle}
          titleId="home-courses-title"
          description={coursesIntro}
        />

        <Stagger
          as="ul"
          className="mt-10 grid gap-4 sm:grid-cols-2 sm:gap-5 lg:mt-12 lg:grid-cols-3 lg:gap-6"
        >
          {courses.map((course) => (
            <StaggerItem as="li" key={course.slug}>
              <FeatureCard
                icon={<CourseIcon slug={course.slug} />}
                title={course.title}
                description={course.summary}
                href={course.href}
              />
            </StaggerItem>
          ))}
        </Stagger>

        <Reveal className="mt-10 flex justify-center lg:mt-12">
          <Link
            href={coursesIndexHref}
            className={cn(buttonVariants({ variant: "outline", size: "cta" }))}
          >
            View All Courses
            <ArrowRight aria-hidden="true" />
          </Link>
        </Reveal>
      </Container>
    </Section>
  );
}
