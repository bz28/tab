import { effectiveLabels, findRow, openOn, refundedCharges, sameRef } from "./ledger";
import { leftOnPayment, linkToShares } from "./links";
import { splitCustom, splitEven, type Changed } from "./split";
import { fail, ME, ok, type Cents, type Ledger, type PersonId, type Result, type RowId, type Settlement, type Share, type ShareRef } from "./types";

/**
 * One thing a payback paid for, and how much of the payment goes to it (positive cents): a purchase
 * (`rowId`), or what the sender owed you from before Tab (`startingBalanceId`).
 */
export type PaidFor = { rowId: RowId; amount: Cents } | { startingBalanceId: string; amount: Cents };

/**
 * "What did Sean pay you back for?": the purchases you pick (or what he owed
 * before Tab), each with how much of the payment went to it. On each
 * purchase, what `person` already owes on it is paid first; only the rest
 * grows their share, taken out of your own part, so the shares still add up
 * exactly to the row (rule 4). Then the payment is linked to exactly what
 * was picked, never more than it holds. Island Grind −$173.65, Sean pays
 * +$47: Sean's share is $47, linked, and your part of it is $126.65. Alex
 * paying $70 for the tickets he already owes $70 on just links it.
 *
 * Only a purchase (Spending, money out, not dropped) can be paid for, and
 * only up to what they owe on it plus your own part ("more-than-yours"). On
 * a purchase with a refund, only what they already owe ("purchase-refunded"
 * past that): a refund shrinks every share in proportion, so a share grown
 * here couldn't be linked for exactly what you picked; that split is made on
 * the purchase's own screen. A
 * starting balance must be the sender's, up to what's open on it.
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
  const left = leftOnPayment(ledger, paymentRowId);
  const total = picks.reduce((sum, p) => sum + p.amount, 0);
  if (total > left) return fail({ code: "payment-over", over: total - left });
  let next = ledger;
  const loose: Settlement[] = [];
  const seen = new Set<string>();
  const refunded = refundedCharges(ledger);
  const links: { share: ShareRef; amount: Cents }[] = [];
  for (const pick of picks) {
    if (!Number.isSafeInteger(pick.amount) || pick.amount <= 0) return fail({ code: "not-cents", value: pick.amount });
    if ("startingBalanceId" in pick) {
      const balance = next.startingBalances.find((b) => b.id === pick.startingBalanceId);
      if (!balance || balance.person !== person || seen.has(balance.id)) return fail({ code: "not-owed", share: { startingBalanceId: pick.startingBalanceId } });
      seen.add(balance.id);
      links.push({ share: { startingBalanceId: balance.id }, amount: pick.amount });
      continue;
    }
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
    // Growing a share on a refunded purchase can't land exactly (the refund shrinks it in proportion): that's split
    // on its own screen. Paying what they already owe on it is just a link.
    if (grow > 0 && refunded.has(row.id)) return fail({ code: "purchase-refunded", rowId: pick.rowId, over: grow });
    const yours = -(labels.shares.find((s) => s.person === ME)?.amount ?? 0);
    if (grow > yours) return fail({ code: "more-than-yours", rowId: pick.rowId, over: grow - yours });
    links.push({ share: { rowId: row.id, person }, amount: pick.amount });
    if (grow === 0) continue;
    const shares: Share[] = labels.shares.map((s) =>
      s.person === ME ? { ...s, amount: s.amount + grow } : s.person === person ? { ...s, amount: s.amount - grow } : s,
    );
    // A share this payback makes says so, exactly: unlinking it can then ask whether they were in this at all.
    if (!theirs) shares.push({ person, amount: -grow, madeBy: paymentRowId });
    const split = splitCustom(next, row.id, shares);
    if (!split.ok) return split;
    next = split.value.ledger;
    loose.push(...split.value.loose);
  }
  // Exactly what was picked: a share or balance with less open refuses ("share-over"), never a quiet clamp.
  const linked = linkToShares(next, paymentRowId, links);
  if (!linked.ok) return linked;
  return ok({ ledger: linked.value.ledger, links: linked.value.links, loose });
}

/**
 * "They weren't in this": the inverse of a payback that made someone's share. Unlinks the payment from the share it
 * made (`madeBy`) and takes that share off the purchase, in one step. What comes back goes where it came from: a
 * custom split gives it back to you (the payback took it out of your part, so Alex, who was on it all along, never
 * pays more); an even split re-splits evenly among everyone left, as an even split always does. Anything else
 * that had settled their share comes loose and is returned. Pietro's −$60, just you; Sam pays +$20 for it (you
 * $40, Sam $20, linked); take it back: you $60, nothing linked, the payment has its $20 left again.
 */
export function takeBack(ledger: Ledger, paymentRowId: RowId, share: { rowId: RowId; person: PersonId }): Result<Changed> {
  const row = findRow(ledger, share.rowId);
  if (!row) return fail({ code: "not-found", what: `row ${share.rowId}` });
  const labels = effectiveLabels(ledger, row);
  const theirs = labels.shares.find((s) => s.person === share.person);
  if (!theirs || share.person === ME || theirs.madeBy !== paymentRowId) return fail({ code: "not-made-by", rowId: paymentRowId });
  const unlinked = { ...ledger, settlements: ledger.settlements.filter((s) => !(s.kind === "link" && s.paymentRowId === paymentRowId && sameRef(s.share, share))) };
  const rest = labels.shares.filter((s) => s.person !== share.person);
  if (rest.length === 0) return fail({ code: "last-person" });
  if (labels.mode === "even") return splitEven(unlinked, row.id, rest.map((s) => s.person));
  const mine = rest.some((s) => s.person === ME);
  const back: Share[] = mine ? rest.map((s) => (s.person === ME ? { ...s, amount: s.amount + theirs.amount } : s)) : [{ person: ME, amount: theirs.amount }, ...rest];
  return splitCustom(unlinked, row.id, back);
}
