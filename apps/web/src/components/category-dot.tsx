import type { CategoryColor } from "@/lib/labels/state";
import { cn } from "@/lib/utils";

/** Full class names, so Tailwind sees each one. */
export const categoryColorClass: Record<CategoryColor, string> = {
  blue: "bg-cat-blue",
  purple: "bg-cat-purple",
  green: "bg-cat-green",
  amber: "bg-cat-amber",
  red: "bg-cat-red",
  pink: "bg-cat-pink",
  teal: "bg-cat-teal",
  gray: "bg-cat-gray",
};

/** A category's color, as a small dot beside its name. */
export function CategoryDot({ color, className }: { color: CategoryColor | undefined; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        color ? categoryColorClass[color] : "border border-muted-foreground/50",
        className,
      )}
    />
  );
}
