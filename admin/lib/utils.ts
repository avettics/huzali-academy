import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/* The standard shadcn class helper: clsx for conditions, tailwind-merge for conflicts. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
