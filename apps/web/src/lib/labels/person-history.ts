/**
 * A person's page, laid out to answer "what do they still owe me for?" first: their open shares (and what came loose
 * from their paybacks, waiting for you), then everything settled, one line per payment with its pieces under it,
 * by month. Pure: it only arranges `personSheet`'s items.
 */
import type { Cents, LocalDate } from "@tab/ledger";

import { formatCents } from "@/lib/money";

import type { PersonItem } from "./sheets";

type LinkItem = Extract<PersonItem, { kind: "link" }>;

/** One line of a person's settled history: a payment with the pieces it paid, or any other item as it is. */
export type HistoryLine =
  | { kind: "payment"; key: string; date: LocalDate; payment: LinkItem["payment"]; amount: Cents; pieces: LinkItem[] }
  | Exclude<PersonItem, LinkItem>;

export interface PersonSections {
  /** What they still owe you for (each share or debt from before Tab with something open), and what came loose, newest first. */
  open: PersonItem[];
  /** Everything else, one line per payment, grouped by month (`YYYY-MM`), newest first. */
  paidBack: { month: string; lines: HistoryLine[] }[];
  /** How many lines `paidBack` holds: "Paid back · N". */
  paidBackCount: number;
}

/** Whether an item is still owed (or waits for you): it goes in Open, never folded away. */
const isOpen = (item: PersonItem) => ((item.kind === "share" || item.kind === "startingBalance") && item.open > 0) || item.kind === "loose";

/** Splits `items` (newest first, as `personSheet` gives them) into Open and Paid back, each payment's pieces on one line. */
export function personSections(items: readonly PersonItem[]): PersonSections {
  const open = items.filter(isOpen);
  const lines: HistoryLine[] = [];
  const payments = new Map<string, Extract<HistoryLine, { kind: "payment" }>>();
  for (const item of items) {
    if (isOpen(item)) continue;
    if (item.kind !== "link") {
      lines.push(item);
      continue;
    }
    const had = payments.get(item.payment.id);
    if (had) {
      had.amount += item.amount;
      had.pieces.push(item);
      continue;
    }
    const line = { kind: "payment" as const, key: `payment:${item.payment.id}`, date: item.date, payment: item.payment, amount: item.amount, pieces: [item] };
    payments.set(item.payment.id, line);
    lines.push(line);
  }
  const paidBack: PersonSections["paidBack"] = [];
  for (const line of lines) {
    const month = line.date.slice(0, 7);
    const last = paidBack.at(-1);
    if (last?.month === month) last.lines.push(line);
    else paidBack.push({ month, lines: [line] });
  }
  return { open, paidBack, paidBackCount: lines.length };
}

/** Where a share (or a debt from before Tab) stands, always said: "$117.06 open", "$57.06 of $117.06 open" or "settled". */
export function shareStatus(item: { open: Cents; amount: Cents }): string {
  if (item.open <= 0) return "settled";
  return item.open < item.amount ? `${formatCents(item.open)} of ${formatCents(item.amount)} open` : `${formatCents(item.open)} open`;
}
