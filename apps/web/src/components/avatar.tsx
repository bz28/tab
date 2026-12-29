import { cn } from "@/lib/utils";

/**
 * Friends' faces and merchants' tiles. A friend is a colored circle with their
 * initial; a merchant is the bank's logo when it sent one, else a rounded tile
 * with its initial. Colors come from a small palette (globals.css --friend-*),
 * each readable with white text (4.5:1 or more), picked by a stable hash of the
 * name, so a friend and their Venmo rows share a color on every screen.
 */
const palette = [
  "bg-[var(--friend-1)]",
  "bg-[var(--friend-2)]",
  "bg-[var(--friend-3)]",
  "bg-[var(--friend-4)]",
  "bg-[var(--friend-5)]",
  "bg-[var(--friend-6)]",
  "bg-[var(--friend-7)]",
  "bg-[var(--friend-8)]",
] as const;

/** A stable color slot for a key (a person's id, a merchant's name). */
export function colorOf(key: string): (typeof palette)[number] {
  // FNV-1a: every letter moves the result, so similar names still spread across the palette.
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193);
  return palette[(hash >>> 0) % palette.length]!;
}

/** The first letter that shows a name: "Alex Chen" → "A", "7-Eleven" → "7". */
export function initialOf(name: string): string {
  const match = /[\p{L}\p{N}]/u.exec(name);
  return (match?.[0] ?? "?").toUpperCase();
}

const sizes = {
  xs: "size-6 text-[0.6875rem]",
  sm: "size-8 text-caption",
  md: "size-11 text-body",
  lg: "size-14 text-title",
  xl: "size-18 text-[1.625rem]",
} as const;

export type AvatarSize = keyof typeof sizes;

/** A friend's face: their initial on the color their name picks (the same as their Venmo rows' tiles). "You" are ink. */
export function Avatar({
  name,
  size = "md",
  me,
  muted,
  className,
}: {
  name: string;
  size?: AvatarSize;
  me?: boolean;
  /** Not in it (the Split sheet's faces you haven't tapped). */
  muted?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-slot="avatar"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold select-none",
        sizes[size],
        muted ? "bg-secondary text-muted-foreground" : me ? "bg-primary text-primary-foreground" : cn(colorOf(name), "text-white"),
        className,
      )}
    >
      {initialOf(name)}
    </span>
  );
}

/** A merchant: the bank's logo when it sent one (https only), else its initial on a tile. */
export function MerchantTile({ name, logoUrl, size = "md", className }: { name: string; logoUrl?: string | undefined; size?: "sm" | "md" | "lg"; className?: string }) {
  const box = size === "lg" ? "size-14 rounded-2xl text-title" : size === "sm" ? "size-8 rounded-[9px] text-caption" : "size-9.5 rounded-[10px] text-body";
  if (logoUrl) {
    return (
      // A plain <img>: the logo is the bank's, sized here; no optimizer in between.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt=""
        aria-hidden
        data-slot="merchant-logo"
        referrerPolicy="no-referrer"
        loading="lazy"
        className={cn("shrink-0 bg-card object-cover ring-1 ring-border", box, className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      data-slot="merchant-tile"
      className={cn("inline-flex shrink-0 items-center justify-center font-bold text-white select-none", box, colorOf(name), className)}
    >
      {initialOf(name)}
    </span>
  );
}
