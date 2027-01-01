import { asIsType, changedByYou, effectiveLabels, findRow, indexLedger, owedOn, reapplyRefunds, retype, settlementCounts, trimPayment, trimRefunds, trimSettlements } from "./ledger";
import { evenParts, proportionalParts, sum } from "./money";
import type { Changed } from "./split";
import { fail, ok, type Labels, type Ledger, type Result, type RowId, type Settlement } from "./types";

/**
 * Mark money in as a Refund of a Spending row. Its shares are the refund
 * spread across what's left of the row's shares, in proportion, so each
 * share shrinks: +$40 back on a $100 dinner split 50/50 leaves $30 each.
 * A settlement that no longer fits its smaller share comes loose, and so
 * do any links the refund row itself had as a payback.
 */
export function applyRefund(ledger: Ledger, refundRowId: RowId, originalRowId: RowId): Result<Changed> {
  const refund = findRow(ledger, refundRowId);
  const original = findRow(ledger, originalRowId);
  if (!refund || refund.removed) return fail({ code: "not-found", what: `row ${refundRowId}` });
  if (!original || original.removed) return fail({ code: "not-found", what: `row ${originalRowId}` });
  if (refund.amount <= 0) return fail({ code: "not-money-in", rowId: refundRowId });
  const originalLabels = effectiveLabels(ledger, original);
  if (originalLabels.type !== "Spending") return fail({ code: "not-found", what: `Spending row ${originalRowId}` });
  const otherRefunds = ledger.rows.filter(
    (r) => r.id !== refundRowId && !r.removed && ledger.labels[r.id]?.type === "Refund" && ledger.labels[r.id]?.refundOf === originalRowId,
  );
  const refundable = -original.amount - sum(otherRefunds.map((r) => r.amount));
  if (refund.amount > refundable) return fail({ code: "refund-too-big", over: refund.amount - refundable });
  // The charge is Spending: held to that by its refund from now on, so where only a payee rule made it Spending, that
  // becomes yours here (a refund never rests on a rule you can edit or delete).
  const charge = ledger.labels[originalRowId] === undefined && asIsType(original) !== "Spending" ? { [originalRowId]: originalLabels } : {};
  const labels = {
    ...retype(effectiveLabels(ledger, refund), "Refund"),
    categoryId: originalLabels.categoryId,
    mode: "custom" as const,
    refundOf: originalRowId,
  };
  // Money in is a refund or a payback, never both: links it had come loose.
  const isLink = (s: Settlement) => s.kind === "link" && s.paymentRowId === refundRowId;
  const unlinked = { ...ledger, settlements: ledger.settlements.filter((s) => !isLink(s)) };
  // reapplyRefunds fills in the shares, so every refund of the row is spread the same way.
  const next = reapplyRefunds({ ...unlinked, labels: { ...ledger.labels, ...charge, [refundRowId]: labels } }, originalRowId);
  const trimmed = trimSettlements(next, [originalRowId]);
  return ok({ ledger: trimmed.ledger, loose: [...ledger.settlements.filter(isLink), ...trimmed.loose] });
}

/** True when nothing in the ledger mentions `rowId`: no labels, no settlement on its shares or from it, no refund of it. */
function untouched(ledger: Ledger, rowId: RowId): boolean {
  return (
    !changedByYou(ledger, { id: rowId }) &&
    !Object.values(ledger.labels).some((l) => l.refundOf === rowId) &&
    !ledger.settlements.some((s) => ("rowId" in s.share && s.share.rowId === rowId) || (s.kind === "link" && s.paymentRowId === rowId))
  );
}

/**
 * The bank swapped a pending row for a posted one (often with a tip). The
 * posted row is the same purchase, so it takes the pending row's place:
 * everything that mentions the pending row (its labels, settlements on its
 * shares, links from it, refunds of it) is moved to the posted row, then the
 * amounts are fitted to the posted amount:
 * - an even split re-splits; a custom split gets the difference spread in
 *   proportion and is flagged for you to confirm;
 * - a refund is re-derived from its charge, within what's left to refund;
 * - links and refunds that no longer fit come loose (`loose`, `looseRefunds`).
 * - what it moves counts again (`settlementCounts`: the pending row was
 *   dropped by the bank, so it didn't): a link or cash that no longer fits
 *   the other payment or share it meets (you relinked that money meanwhile)
 *   comes loose too, so your newer decision stands.
 * The posted row must be untouched (it just arrived), so two sets of
 * decisions are never merged by guessing. Once carried, nothing mentions the
 * pending row, so running it again changes nothing. Marking the pending row
 * `removed` is the sync's job (it comes from the bank).
 */
export function carryOver(ledger: Ledger, pendingRowId: RowId, postedRowId: RowId): Result<Changed & { looseRefunds: RowId[] }> {
  const pending = findRow(ledger, pendingRowId);
  const posted = findRow(ledger, postedRowId);
  if (!pending) return fail({ code: "not-found", what: `row ${pendingRowId}` });
  if (!posted) return fail({ code: "not-found", what: `row ${postedRowId}` });
  if (untouched(ledger, pendingRowId)) return ok({ ledger, loose: [], looseRefunds: [] });
  if (!untouched(ledger, postedRowId)) return fail({ code: "posted-already-labeled", rowId: postedRowId });
  if (pending.amount * posted.amount <= 0) return fail({ code: "sign-changed", rowId: postedRowId });

  const old = ledger.labels[pendingRowId];
  const rename = (id: RowId) => (id === pendingRowId ? postedRowId : id);
  // Labels that name the pending row name the posted one: a refund of it, and a share a payback from it made.
  const renamed = (l: Labels): Labels => {
    const shares = l.shares.some((s) => s.madeBy === pendingRowId) ? l.shares.map((s) => (s.madeBy === pendingRowId ? { ...s, madeBy: postedRowId } : s)) : l.shares;
    const moved = shares === l.shares ? l : { ...l, shares };
    return l.refundOf === pendingRowId ? { ...moved, refundOf: postedRowId } : moved;
  };
  const labels = Object.fromEntries(
    Object.entries(ledger.labels)
      .filter(([id]) => id !== pendingRowId)
      .map(([id, l]) => [id, renamed(l)]),
  );
  if (old) labels[postedRowId] = refit(old, pending.amount, posted.amount);
  const settlements = ledger.settlements.map(
    (s): Settlement => ({
      ...s,
      share: "rowId" in s.share ? { rowId: rename(s.share.rowId), person: s.share.person } : s.share,
      ...(s.kind === "link" ? { paymentRowId: rename(s.paymentRowId) } : {}),
    }),
  );
  const moved = { ...ledger, labels, settlements };

  const revived = new Set(moved.settlements.filter((s, i) => {
    const was = ledger.settlements[i];
    return was !== undefined && !settlementCounts(was, (id) => findRow(ledger, id)) && settlementCounts(s, (id) => findRow(moved, id));
  }));

  // A refund follows its charge's rules: re-derived from it, never more than is left to refund.
  if (old?.refundOf !== undefined) {
    const refund = applyRefund(moved, postedRowId, old.refundOf);
    if (!refund.ok) return refund;
    const fitted = fitRevived(refund.value.ledger, revived, postedRowId);
    return ok({ ledger: fitted.ledger, loose: [...refund.value.loose, ...fitted.loose], looseRefunds: [] });
  }
  const refunds = trimRefunds(moved, postedRowId);
  const payment = trimPayment(reapplyRefunds(refunds.ledger, postedRowId), postedRowId);
  const trimmed = trimSettlements(payment.ledger, [postedRowId]);
  const fitted = fitRevived(trimmed.ledger, revived, postedRowId);
  return ok({ ledger: fitted.ledger, loose: [...payment.loose, ...trimmed.loose, ...fitted.loose], looseRefunds: refunds.loose });
}

/**
 * Settlements `carryOver` made count again, fitted to the other end they meet: the payment a link came from, or the
 * share it settles, when that isn't the posted row (whose own amounts the trims above already fit). Newest first, a
 * revived one lets go while that end holds more than it has; it comes loose and is returned.
 */
function fitRevived(ledger: Ledger, revived: ReadonlySet<Settlement>, postedRowId: RowId): { ledger: Ledger; loose: Settlement[] } {
  let next = ledger;
  const loose: Settlement[] = [];
  for (const s of [...next.settlements].reverse()) {
    if (!revived.has(s)) continue;
    const at = indexLedger(next);
    const paymentOver = s.kind === "link" && s.paymentRowId !== postedRowId && at.linkedFrom(s.paymentRowId) > Math.max(0, at.row(s.paymentRowId)?.amount ?? 0);
    const shareOver = !("rowId" in s.share && s.share.rowId === postedRowId) && at.settledOn(s.share) > Math.max(0, owedOn(next, s.share, at));
    if (!paymentOver && !shareOver) continue;
    loose.unshift(s);
    next = { ...next, settlements: next.settlements.filter((x) => x !== s) };
  }
  return { ledger: next, loose };
}

/** Labels fitted to a new amount: even re-splits; custom spreads the difference in proportion, to confirm. */
function refit(labels: Labels, from: number, to: number): Labels {
  if (labels.mode === "even") {
    const parts = evenParts(to, labels.shares.length);
    return { ...labels, shares: labels.shares.map((s, i) => ({ ...s, amount: parts[i] ?? 0 })) };
  }
  if (labels.refundOf !== undefined || from === to) return labels;
  const spread = proportionalParts(
    to - from,
    labels.shares.map((s) => s.amount),
  );
  return { ...labels, shares: labels.shares.map((s, i) => ({ ...s, amount: s.amount + (spread[i] ?? 0) })), toConfirm: true };
}
