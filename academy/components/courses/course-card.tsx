import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { CourseIllustration } from "@/components/courses/course-illustration";
import { Card } from "@/components/ui/card";
import type { Course } from "@/lib/courses";
import { cn } from "@/lib/utils";

type CourseCardProps = {
  course: Course;
  /** Title level: 3 (default) under a section h2; 2 directly under a page h1. */
  headingLevel?: 2 | 3;
};

/*
 * A course cover card: the course's 16:9 line illustration on the
 * Page Header's surface, then its title and summary in the FeatureCard's typography. Cards
 * in a row share one height.
 *
 * With `href` the whole card is one link, with the FeatureCard's hover:
 * the border lifts and the arrow nudges. Without it the card is static.
 */
export function CourseCard({ course, headingLevel = 3 }: CourseCardProps) {
  const { slug, title, summary, href } = course;
  const Title = headingLevel === 2 ? "h2" : "h3";

  const card = (
    <Card
      className={cn(
        "h-full gap-0 pt-0",
        href &&
          "transition-shadow duration-200 group-hover/course:shadow-md group-hover/course:ring-primary/25",
      )}
    >
      <div className="aspect-video border-b bg-surface-alt p-4">
        <CourseIllustration slug={slug} className="size-full" />
      </div>
      <div className="px-6 pt-6">
        <div className="flex items-start justify-between gap-4">
          <Title className="font-heading text-xl leading-tight font-semibold tracking-tight text-balance text-foreground">
            {title}
          </Title>
          {href ? (
            <ArrowRight
              aria-hidden="true"
              className="mt-1 size-4 shrink-0 text-muted-foreground transition-colors group-hover/course:text-primary group-focus-visible/course:text-primary motion-safe:transition-[color,translate] motion-safe:duration-200 motion-safe:group-hover/course:translate-x-0.5"
            />
          ) : null}
        </div>
        <p className="mt-2 text-sm leading-relaxed text-pretty text-muted-foreground">
          {summary}
        </p>
      </div>
    </Card>
  );

  return href ? (
    <Link href={href} className="group/course block h-full rounded-xl">
      {card}
    </Link>
  ) : (
    card
  );
}
