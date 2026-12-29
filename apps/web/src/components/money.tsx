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

/**
 * A big number: Instrument Serif, the cents smaller ("$545" + ".15"), with the
 * true minus (−). The whole amount stays one piece of text for screen readers
 * and tests.
 */
export function HeroMoney({ cents, currency = "USD", signed, wholeDollars, colorIn, className }: MoneyProps) {
  const text = formatCents(cents, currency, { signed, wholeDollars });
  const dot = text.lastIndexOf(".");
  const [whole, fraction] = dot === -1 ? [text, ""] : [text.slice(0, dot), text.slice(dot)];
  return (
    <span data-slot="money" className={cn("hero inline-block leading-[1.15] whitespace-nowrap", colorIn && cents > 0 && "text-positive", className)}>
      {whole}
      {fraction && <span className="text-[0.56em]">{fraction}</span>}
    </span>
  );
}
