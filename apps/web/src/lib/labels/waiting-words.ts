import { formatDay, type ThisYear } from "@/lib/dates";
import { formatCents } from "@/lib/money";

import type { Change } from "./changes";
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

/**
 * "Keep it as income", the one answer everywhere (the Link sheet, a payment's screen, its To review card): the money
 * that isn't linked counts as income, and the payment stops waiting. Nothing linked yet, it isn't a payback at all,
 * so it becomes Income, filed as income (`notPayback`, the same as Income or a gift); part of it linked, those links
 * stay and only the rest counts as income (`setRestIsIncome`).
 */
export function keepAsIncome(payment: { id: string; amount: number }, left: number): Change {
  return left >= payment.amount ? { kind: "notPayback", paymentRowId: payment.id } : { kind: "setRestIsIncome", paymentRowId: payment.id, restIsIncome: true };
}
