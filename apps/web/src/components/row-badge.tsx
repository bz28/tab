import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * The small labels on a row. Grey by default; the accent for a split, green
 * for a payback (money back is good), amber for "$X left" (needs you).
 */
export type RowBadgeKind =
  | { kind: "justMe" }
  | { kind: "split"; people: number }
  | { kind: "notMine" }
  | { kind: "payback" }
  | { kind: "transfer" }
  | { kind: "pending" }
  /** The hidden side of a pair: where its money counts ("counted in Venmo", `sameMoneyWords`). */
  | { kind: "sameMoney"; text: string }
  | { kind: "left"; cents: number; currency?: string }
  /** Counted here and on another row until you answer the question about them (a tie, or what a dropped pending row posted as). */
  | { kind: "countsTwice" };

/** The one mark for money counted on two rows until you answer (`RowView.countsTwice`). */
export const COUNTS_TWICE = "counts twice";

const tones = {
  neutral: "bg-secondary text-muted-foreground",
  accent: "bg-primary-soft text-primary-soft-foreground",
  positive: "bg-positive-soft text-positive",
  attention: "bg-attention-soft text-attention",
} as const;

function describe(badge: RowBadgeKind): { text: string; tone: keyof typeof tones } {
  switch (badge.kind) {
    case "justMe":
      return { text: "just me", tone: "neutral" };
    case "split":
      return { text: `split ${badge.people}`, tone: "accent" };
    case "notMine":
      return { text: "not mine", tone: "neutral" };
    case "payback":
      return { text: "payback", tone: "positive" };
    case "transfer":
      return { text: "transfer", tone: "neutral" };
    case "pending":
      return { text: "pending", tone: "neutral" };
    case "sameMoney":
      return { text: badge.text, tone: "neutral" };
    case "countsTwice":
      return { text: COUNTS_TWICE, tone: "attention" };
    case "left":
      return { text: `${formatCents(badge.cents, badge.currency)} left`, tone: "attention" };
  }
}

export function RowBadge({ badge, className }: { badge: RowBadgeKind; className?: string }) {
  const { text, tone } = describe(badge);
  return (
    <span
      data-slot="row-badge"
      className={cn(
        "inline-flex h-6 items-center rounded-full px-2.5 text-caption font-medium whitespace-nowrap tabular-nums",
        tones[tone],
        className,
      )}
    >
      {text}
    </span>
  );
}
