import type { Metadata } from "next";

import { CourseGrid } from "@/components/courses/course-grid";
import { Container } from "@/components/layout/container";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { courses } from "@/lib/courses";

const description =
  "Explore practical, hands-on beauty courses designed to help you develop skills, build confidence and discover new opportunities.";

export const metadata: Metadata = {
  title: "Courses",
  description,
};

export default function CoursesPage() {
  return (
    <>
      <PageHeader
        title="Find your path in beauty."
        description="Hands-on beauty courses that build practical skills."
        artwork="beauty"
      />

      {/* The shared CTA below is also white: no doubled bottom padding. */}
      <Section spacing="compact" className="pb-0 sm:pb-0 lg:pb-0">
        <Container>
          {/* Cards sit directly under the page h1, so their titles are h2s. */}
          <CourseGrid courses={courses} headingLevel={2} eagerCount={3} />
        </Container>
      </Section>
    </>
  );
}
