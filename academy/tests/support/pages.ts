import { courses } from "@/lib/courses";
import { TOKEN } from "./api";

/* Every public page. Add new pages here. */
export const publicPages = [
  "/",
  "/academy",
  "/academy/our-story",
  "/academy/our-team",
  "/courses",
  ...courses.map((course) => `/courses/${course.slug}`),
  "/admissions",
  "/apply",
  "/support",
  "/contact",
  "/partnerships",
  "/partnerships/become-a-partner",
  "/gallery",
  "/awards",
  "/privacy-notice",
];

/* Everything a visitor can see, with the pages that depend on the API. */
export const allViews = [
  ...publicPages,
  "/apply?intake=january",
  "/apply?intake=march",
  `/apply/application#t=${TOKEN}`,
  "/no-such-page",
];

/* A test title without the private part of an address. */
export function viewName(path: string) {
  return path.split("#")[0];
}
