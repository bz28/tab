import { formatCents, type FormatCentsOptions } from "@/lib/money";
import { cn } from "@/lib/utils";

type MoneyProps = FormatCentsOptions & {
  /** Integer cents. Money out is negative. */
  cents: number;
  currency?: string;
  /** Green for money in. Off for balances and totals, which are not "good" or "bad". */
  colorIn?: boolean;
  className?: string;
};

/** An amount, in tabular numbers so columns of money line up. */
export function Money({ cents, currency = "USD", signed, wholeDollars, colorIn, className }: MoneyProps) {
  return (
    <span
      data-slot="money"
      className={cn("tabular-nums whitespace-nowrap", colorIn && cents > 0 && "text-positive", className)}
    >
      {formatCents(cents, currency, { signed, wholeDollars })}
    </span>
  );
}
