import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Tab's own type scale (globals.css). Without this, tailwind-merge reads
// "text-title" as a color and drops the button's text color next to it.
const twMerge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: ["caption", "body", "title", "heading", "display"] }] } },
});

/** Joins class names and lets later Tailwind classes win (shadcn/ui's helper). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
