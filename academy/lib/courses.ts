import type { StaticImageData } from "next/image";

import makeupPhoto from "@/public/academy/huzali-academy-hands-on-makeup-application.jpeg";
import heroPhoto from "@/public/hero/hero.jpg";

/*
 * Local course content for the public site. This is the only place course
 * data lives until a CMS/backend source replaces it; components and routes
 * consume the `Course` shape, not this file's details.
 */

export type CourseImage = {
  src: StaticImageData;
  /**
   * Describes what the photograph actually shows. Empty when the image is
   * decorative (e.g. temporary photography that doesn't depict the course);
   * the course title carries the meaning.
   */
  alt: string;
  /** Optional Tailwind `object-*` position class for the crop. */
  position?: string;
};

export type Course = {
  slug: string;
  title: string;
  /** One short line under the title in the course page's header. */
  tagline: string;
  /**
   * Course-specific introduction, used as the course page's meta
   * description. Describes the skill only: no modules, durations,
   * qualifications or outcomes until they are confirmed.
   */
  summary: string;
  /** "About This Course" on the course page: heading and one paragraph. */
  about: { title: string; text: string };
  /**
   * The six approved learning areas listed on the course page. A short
   * overview, not a certified syllabus.
   */
  learningPoints: [string, string, string, string, string, string];
  /**
   * Large photograph on the course page: only an approved Huzali photograph
   * that shows this discipline. Without one the page shows a neutral
   * "photo to be added" area.
   */
  photo?: CourseImage;
  /** Course page. Omit to render the card without a link. */
  href?: string;
  /** Card photograph (homepage, courses index and "More courses"). */
  image?: CourseImage;
};

/** The all-courses page. */
export const coursesIndexHref = "/courses";

/** Approved heading for the Courses section and courses index. */
export const coursesTitle = "Learn a skill. Shape your future.";

/** Approved short introduction for the Courses section and courses index. */
export const coursesIntro =
  "Discover hands-on beauty training designed to build practical skills, creativity and professional confidence.";

/*
 * TEMPORARY PHOTOGRAPHY: every course reuses the authentic hero training
 * photograph, with a different crop, until individual course photographs
 * are supplied. Replace each `image` (src, alt and position) individually.
 */
const temporaryImage = (position: string): CourseImage => ({
  src: heroPhoto,
  alt: "",
  position,
});

const course = ({
  position,
  ...details
}: Omit<Course, "href" | "image"> & {
  /** Crop of the temporary card photograph. */
  position: string;
}): Course => ({
  ...details,
  href: `${coursesIndexHref}/${details.slug}`,
  image: temporaryImage(position),
});

/* Courses, in display order. */
export const courses: Course[] = [
  course({
    slug: "makeup-artistry",
    title: "Makeup Artistry",
    tagline: "Build practical skills and confidence in makeup application.",
    summary:
      "Develop practical makeup artistry skills, explore creative techniques and build confidence in professional beauty application.",
    about: {
      title: "Discover the art of makeup.",
      text: "This course introduces you to makeup artistry through practical learning. Starting with tools, hygiene and skin preparation, you’ll explore colour matching, complexion, eye and brow techniques, and looks for everyday wear and special occasions.",
    },
    learningPoints: [
      "Makeup tools, products and hygiene.",
      "Skin preparation and colour matching.",
      "Foundation, contouring and highlighting.",
      "Eye makeup and eyebrow techniques.",
      "Everyday and occasion makeup.",
      "Professional makeup application.",
    ],
    photo: {
      src: makeupPhoto,
      alt: "A Huzali Academy instructor applies makeup to a seated student, who has her eyes closed.",
      position: "object-[50%_50%]",
    },
    position: "object-[62%_50%]",
  }),
  course({
    slug: "hair-styling",
    title: "Hair Styling",
    tagline: "Develop creativity and precision in hair styling.",
    summary:
      "Explore practical hair styling techniques and develop the creativity, precision and confidence needed to build your craft.",
    about: {
      title: "Discover the art of hair styling.",
      text: "This course introduces you to hair styling with care at its centre. You’ll explore hair and scalp care, washing and conditioning, blow-drying, braiding and protective styles, along with salon hygiene and how to look after clients.",
    },
    learningPoints: [
      "Hair and scalp care.",
      "Hair washing and conditioning.",
      "Sectioning and blow-drying.",
      "Braiding and protective styling.",
      "Hair styling and finishing.",
      "Salon hygiene and client care.",
    ],
    position: "object-[30%_50%]",
  }),
  course({
    slug: "nail-technology",
    title: "Nail Technology & Nail Art",
    tagline: "Learn nail care and nail art with attention to detail.",
    summary:
      "Learn essential nail care and nail art techniques while developing practical skills, attention to detail and creativity.",
    about: {
      title: "Discover the art of nail design.",
      text: "This course introduces you to nail care and nail art. From hygiene and nail preparation to manicures, pedicures, gel polish, enhancements and creative designs, you’ll work with attention to detail and safe product handling.",
    },
    learningPoints: [
      "Nail care and hygiene.",
      "Manicure and pedicure techniques.",
      "Nail shaping and preparation.",
      "Gel polish application.",
      "Nail enhancements and nail art.",
      "Client care and safe product handling.",
    ],
    position: "object-[50%_50%]",
  }),
  course({
    slug: "lash-artistry",
    title: "Lash Artistry",
    tagline: "Practise precise, professional lash application.",
    summary:
      "Build practical lash artistry skills through focused training in application techniques, precision and professional practice.",
    about: {
      title: "Discover the art of lash styling.",
      text: "This course introduces you to lash artistry with a focus on safety and precision. You’ll explore client consultation and eye safety, lash mapping and styling, classic extension application, aftercare and safe removal.",
    },
    learningPoints: [
      "Lash tools, products and hygiene.",
      "Eye safety and client consultation.",
      "Lash mapping and styling.",
      "Classic lash extension application.",
      "Lash maintenance and aftercare.",
      "Safe lash removal techniques.",
    ],
    position: "object-[80%_50%]",
  }),
  course({
    slug: "skincare",
    title: "Skincare",
    tagline: "Build foundational skincare knowledge and technique.",
    summary:
      "Develop foundational skincare knowledge and practical techniques for delivering thoughtful, professional beauty services.",
    about: {
      title: "Discover the foundations of skincare.",
      text: "This course introduces you to thoughtful, professional skincare. You’ll explore skin types and basic skin analysis, products and ingredients, cleansing, exfoliation and basic facial techniques, along with routines and aftercare.",
    },
    learningPoints: [
      "Skin types and basic skin analysis.",
      "Skincare products and ingredients.",
      "Cleansing and exfoliation.",
      "Basic facial treatment techniques.",
      "Skincare routines and aftercare.",
      "Hygiene and client consultation.",
    ],
    position: "object-[95%_50%]",
  }),
  course({
    slug: "massage-therapy",
    title: "Massage Therapy",
    tagline: "Learn massage techniques and client care.",
    summary:
      "Explore foundational massage techniques, professional practice and client care through practical, skills-focused training.",
    about: {
      title: "Discover the practice of massage.",
      text: "This course introduces you to massage therapy with an emphasis on client comfort and safety. You’ll explore basic body anatomy, hygiene, consultation and preparation, fundamental techniques, and relaxation and body massage.",
    },
    learningPoints: [
      "Basic body anatomy.",
      "Massage hygiene and client safety.",
      "Client consultation and preparation.",
      "Fundamental massage techniques.",
      "Relaxation and body massage.",
      "Professional client care.",
    ],
    position: "object-[42%_50%]",
  }),
];

export function getCourse(slug: string) {
  return courses.find((item) => item.slug === slug);
}
