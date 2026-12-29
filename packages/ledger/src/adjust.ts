import { effectiveLabels, findRow, reapplyRefunds, retype, trimPayment, trimRefunds, trimSettlements } from "./ledger";
import { evenParts, proportionalParts, sum } from "./money";
import type { Changed } from "./split";
import { fail, ok, type Ledger, type Result, type RowId, type Settlement, type ShareRef } from "./types";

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
  const next = reapplyRefunds({ ...unlinked, labels: { ...ledger.labels, [refundRowId]: labels } }, originalRowId);
  const trimmed = trimSettlements(next, [originalRowId]);
  return ok({ ledger: trimmed.ledger, loose: [...ledger.settlements.filter(isLink), ...trimmed.loose] });
}

const moveRef = (ref: ShareRef, from: RowId, to: RowId): ShareRef =>
  "rowId" in ref && ref.rowId === from ? { rowId: to, person: ref.person } : ref;

/**
 * The bank swapped a pending row for a posted one, usually with a tip. Your
 * labels move to the posted row, and settlements follow them: links on its
 * shares, links from it (a pending payment), and refunds of it.
 * - An even split re-splits the new amount; a custom split gets the
 *   difference spread in proportion and is flagged for you to confirm.
 * - A refund is re-derived from its charge, within what's left to refund.
 * - Anything that no longer fits a smaller posted amount comes loose: links
 *   (`loose`) and refunds of it (`looseRefunds`, back to unsorted money in).
 * If both rows have labels, the pending row's win (they're what you decided
 * first). An untouched pending row moves only what points at it. Running it
 * again changes nothing: once carried, nothing points at the pending row. Marking the pending row `removed` is the sync's
 * job (it comes from the bank).
 */
export function carryOver(ledger: Ledger, pendingRowId: RowId, postedRowId: RowId): Result<Changed & { looseRefunds: RowId[] }> {
  const pending = findRow(ledger, pendingRowId);
  const posted = findRow(ledger, postedRowId);
  if (!pending) return fail({ code: "not-found", what: `row ${pendingRowId}` });
  if (!posted) return fail({ code: "not-found", what: `row ${postedRowId}` });
  const touches = (s: Settlement) =>
    ("rowId" in s.share && s.share.rowId === pendingRowId) || (s.kind === "link" && s.paymentRowId === pendingRowId);
  const refunded = Object.values(ledger.labels).some((l) => l.refundOf === pendingRowId);
  const old = ledger.labels[pendingRowId];
  // Already carried (or never touched): nothing points at the pending row, so there's nothing to move.
  if (!old && !ledger.settlements.some(touches) && !refunded) return ok({ ledger, loose: [], looseRefunds: [] });
  const labels = Object.fromEntries(
    Object.entries(ledger.labels)
      .filter(([id]) => id !== pendingRowId)
      .map(([id, l]) => [id, l.refundOf === pendingRowId ? { ...l, refundOf: postedRowId } : l]),
  );
  // Only decisions move: an untouched pending row leaves the posted row's own labels alone.
  if (old) {
    let shares = old.shares;
    let toConfirm = old.toConfirm;
    if (old.mode === "even") {
      const parts = evenParts(posted.amount, shares.length);
      shares = shares.map((s, i) => ({ person: s.person, amount: parts[i] ?? 0 }));
    } else if (old.refundOf === undefined && posted.amount !== pending.amount) {
      const spread = proportionalParts(
        posted.amount - pending.amount,
        shares.map((s) => s.amount),
      );
      shares = shares.map((s, i) => ({ person: s.person, amount: s.amount + (spread[i] ?? 0) }));
      toConfirm = true;
    }
    labels[postedRowId] = { ...old, shares, ...(toConfirm ? { toConfirm } : {}) };
  }
  const settlements = ledger.settlements.map(
    (s): Settlement => ({
      ...s,
      share: moveRef(s.share, pendingRowId, postedRowId),
      ...(s.kind === "link" && s.paymentRowId === pendingRowId ? { paymentRowId: postedRowId } : {}),
    }),
  );
  const moved = { ...ledger, labels, settlements };
  // A refund follows its charge's rules: re-derived from it, never more than is left to refund.
  if (old?.refundOf !== undefined) {
    const refund = applyRefund(moved, postedRowId, old.refundOf);
    return refund.ok ? ok({ ...refund.value, looseRefunds: [] }) : refund;
  }
  // Refunds of a charge that posted for less than them let go, newest first, back to unsorted money in.
  const refunds = trimRefunds(moved, postedRowId);
  const payment = trimPayment(reapplyRefunds(refunds.ledger, postedRowId), postedRowId);
  const trimmed = trimSettlements(payment.ledger, [postedRowId]);
  return ok({ ledger: trimmed.ledger, loose: [...payment.loose, ...trimmed.loose], looseRefunds: refunds.loose });
}
