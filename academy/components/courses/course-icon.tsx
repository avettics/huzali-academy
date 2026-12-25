import { createElement } from "react";
import {
  Brush,
  Droplets,
  Eye,
  GraduationCap,
  Hand,
  HandHeart,
  Scissors,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

/*
 * One icon per course discipline, keyed by the course slug in
 * lib/courses.ts. Each course has its own icon; a course added to the
 * catalogue without an entry here falls back to a neutral graduation cap
 * until it is given one.
 */
const courseIcons: Record<string, LucideIcon> = {
  /* A cosmetic brush (Paintbrush reads as decorating). */
  "makeup-artistry": Brush,
  "hair-styling": Scissors,
  /* Nail care and nail art are done on the hand. */
  "nail-technology": Hand,
  "lash-artistry": Eye,
  /* Hydration and serums: the core of skincare. */
  skincare: Droplets,
  /* Hands-on, caring touch. */
  "massage-therapy": HandHeart,
};

/* The course's icon; decorative, since the course name sits beside it. */
export function CourseIcon({
  slug,
  ...props
}: { slug: string } & Omit<LucideProps, "ref">) {
  return createElement(courseIcons[slug] ?? GraduationCap, {
    "aria-hidden": true,
    ...props,
  });
}
