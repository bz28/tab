import { formatDay, type ThisYear } from "@/lib/dates";
import { formatCents } from "@/lib/money";

import type { MoneyIn } from "./sheets";

/**
 * Where a payment that's waiting to be linked came from, in one line, by the sender's first name (never he or she):
 * "$20.00 left of Sam's $47.00 Venmo, Dec 29 · “Pickle + dinner”", or "From Sam's $47.00 Venmo, Dec 29" when none
 * of it is linked yet. What a person's page says of their one waiting payment, and what the Link sheet says under its title.
 */
export function fromWords(m: Pick<MoneyIn, "amount" | "left" | "account" | "date" | "note">, first: string, year: ThisYear): string {
  const what = `${first}'s ${formatCents(m.amount)} ${m.account}, ${formatDay(m.date, year)}${m.note ? ` · “${m.note}”` : ""}`;
  return m.left < m.amount ? `${formatCents(m.left)} left of ${what}` : `From ${what}`;
}

/** The Link sheet's title: what the money still to link was for, by who sent it when Tab knows ("What was Sam's $20.00 for?"). */
export function linkTitle(left: number, first: string | null): string {
  return first ? `What was ${first}'s ${formatCents(left)} for?` : `What was the ${formatCents(left)} for?`;
}
