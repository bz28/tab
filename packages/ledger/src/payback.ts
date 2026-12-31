import { effectiveLabels, findRow, openOn } from "./ledger";
import { leftOnPayment, linkToShares } from "./links";
import { splitCustom } from "./split";
import { fail, ME, ok, type Cents, type Ledger, type PersonId, type Result, type RowId, type Settlement, type Share } from "./types";

/** One purchase a payback paid for, and how much of the payment goes to it (positive cents). */
export interface PaidFor {
  rowId: RowId;
  amount: Cents;
}

/**
 * "What did Sean pay you back for?": the purchases you pick, each with how
 * much of the payment went to it. On each one, what `person` already owes
 * on it is paid first; only the rest grows their share, taken out of your
 * own part, so the shares still add up exactly to the row (rule 4). Then the
 * payment is linked to those shares, which never takes more than the payment
 * holds. Island Grind −$173.65, Sean pays +$47: Sean's share is $47, linked,
 * and your part of it is $126.65. Alex paying $70 for the tickets he already
 * owes $70 on just links it: his share doesn't grow.
 *
 * Only a purchase (Spending, money out, not dropped) can be paid for, and
 * only up to what they owe on it plus your own part ("more-than-yours").
 * Whatever the picks leave of the payment stays on it, "$X left".
 */
export function paidBackFor(
  ledger: Ledger,
  paymentRowId: RowId,
  person: PersonId,
  picks: readonly PaidFor[],
): Result<{ ledger: Ledger; links: Settlement[]; loose: Settlement[] }> {
  if (person === ME) return fail({ code: "not-found", what: "who paid" });
  const payment = findRow(ledger, paymentRowId);
  if (!payment || payment.removed) return fail({ code: "not-found", what: `row ${paymentRowId}` });
  if (payment.amount <= 0) return fail({ code: "not-money-in", rowId: paymentRowId });
  if (picks.length === 0) return fail({ code: "no-people" });
  const total = picks.reduce((sum, p) => sum + p.amount, 0);
  if (total > leftOnPayment(ledger, paymentRowId)) return fail({ code: "payment-over", over: total - leftOnPayment(ledger, paymentRowId) });
  let next = ledger;
  const loose: Settlement[] = [];
  const seen = new Set<RowId>();
  for (const pick of picks) {
    if (!Number.isSafeInteger(pick.amount) || pick.amount <= 0) return fail({ code: "not-cents", value: pick.amount });
    if (seen.has(pick.rowId) || pick.rowId === paymentRowId) return fail({ code: "not-a-purchase", rowId: pick.rowId });
    seen.add(pick.rowId);
    const row = findRow(next, pick.rowId);
    if (!row || row.removed || row.amount >= 0) return fail({ code: "not-a-purchase", rowId: pick.rowId });
    const labels = effectiveLabels(next, row);
    if (labels.type !== "Spending" || labels.refundOf !== undefined) return fail({ code: "not-a-purchase", rowId: pick.rowId });
    // What they still owe on it is paid first; the rest grows their share out of yours (your part, as positive
    // cents: shares carry the row's sign, money out is negative).
    const theirs = labels.shares.some((s) => s.person === person);
    const owed = theirs ? Math.max(0, openOn(next, { rowId: row.id, person })) : 0;
    const grow = Math.max(0, pick.amount - owed);
    const yours = -(labels.shares.find((s) => s.person === ME)?.amount ?? 0);
    if (grow > yours) return fail({ code: "more-than-yours", rowId: pick.rowId, over: grow - yours });
    if (grow === 0) continue;
    const shares: Share[] = labels.shares.map((s) =>
      s.person === ME ? { ...s, amount: s.amount + grow } : s.person === person ? { ...s, amount: s.amount - grow } : s,
    );
    if (!theirs) shares.push({ person, amount: -grow });
    const split = splitCustom(next, row.id, shares);
    if (!split.ok) return split;
    next = split.value.ledger;
    loose.push(...split.value.loose);
  }
  // A refund of the purchase shrinks the new share too: link what it has open, which may be less than picked.
  const linkPicks = picks.map((p) => ({ share: { rowId: p.rowId, person }, amount: Math.min(p.amount, Math.max(0, openOn(next, { rowId: p.rowId, person }))) }));
  const linked = linkToShares(next, paymentRowId, linkPicks);
  if (!linked.ok) return linked;
  return ok({ ledger: linked.value.ledger, links: linked.value.links, loose });
}
