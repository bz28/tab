import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Tab's own type scale (globals.css). Without this, tailwind-merge reads
// "text-title" as a color and drops the button's text color next to it.
// A font size never replaces a line height: in Tailwind 4 a `leading-*` class
// wins over the size's own line height whichever comes first, so dropping it
// (tailwind-merge's default) left HeroMoney's "$" taller than its line, over
// whatever sits above it.
const twMerge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: ["caption", "body", "title", "heading", "display"] }] } },
  override: { conflictingClassGroups: { "font-size": [] } },
});

/** Joins class names and lets later Tailwind classes win (shadcn/ui's helper). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
