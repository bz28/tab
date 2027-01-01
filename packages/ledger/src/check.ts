import { ADDED_ROW_TYPES } from "./added";
import { allRefs, effectiveLabels, indexLedger, owedOn, refKey } from "./ledger";
import { leftOnPayment } from "./links";
import { isCents, sum } from "./money";
import { ME, type Ledger, type RowId, type Settlement, type ShareRef } from "./types";

/** A broken rule found by `check`. */
export type Problem =
  | { code: "shares-dont-add-up"; rowId: RowId; gap: number }
  | { code: "not-cents"; where: string }
  | { code: "payment-over"; rowId: RowId; over: number }
  | { code: "share-over"; share: ShareRef; over: number }
  | { code: "unknown-person"; person: string }
  | { code: "wrong-sign"; rowId: RowId; person: string }
  /** A link from a payment that's gone or the bank dropped: it counts nowhere (`settlementCounts`). */
  | { code: "link-from-gone-payment"; paymentRowId: RowId }
  /** A settlement on a share of a row the bank dropped: it counts nowhere (`settlementCounts`). */
  | { code: "settlement-on-dropped-row"; settlement: Settlement }
  /** A settlement on a share that isn't there: the row has no share for that person now, or the starting balance is gone. */
  | { code: "settlement-on-gone-share"; settlement: Settlement }
  | { code: "refund-of-gone-charge"; rowId: RowId }
  | { code: "refund-over"; rowId: RowId; over: number }
  | { code: "link-from-non-payback"; paymentRowId: RowId }
  /** A row you added is Spending, Income or a Payback (`ADDED_ROW_TYPES`), and never refunded. */
  | { code: "added-row-type"; rowId: RowId }
  | { code: "refund-of-added-row"; rowId: RowId };

/**
 * Every rule the math promises, checked on a whole ledger: amounts are whole
 * cents, shares add up exactly to their row with its sign, links never
 * exceed their payment and come from a Payback that's still there, refunds
 * belong to a live charge and never exceed it, every settlement sits on a
 * share that's there, of a row the bank hasn't dropped, and no share is settled past what it owes (counting
 * only what counts: `settlementCounts`), and a row you added is only ever Spending, Income or a
 * Payback, never refunded (`ADDED_ROW_TYPES`). Empty means sound. It runs on every change, twice (before
 * and after), so it reads one index of the ledger (`indexLedger`) and grows
 * with the ledger's size, never its square.
 */
export function check(ledger: Ledger): Problem[] {
  const problems: Problem[] = [];
  const at = indexLedger(ledger);
  const people = new Set([ME, ...ledger.people.map((p) => p.id)]);
  for (const row of ledger.rows) {
    if (!isCents(row.amount)) problems.push({ code: "not-cents", where: `row ${row.id}` });
    const labels = effectiveLabels(ledger, row);
    for (const s of labels.shares) {
      if (!isCents(s.amount)) problems.push({ code: "not-cents", where: `share ${row.id}/${s.person}` });
      if (!people.has(s.person)) problems.push({ code: "unknown-person", person: s.person });
      if (s.amount * row.amount < 0) problems.push({ code: "wrong-sign", rowId: row.id, person: s.person });
    }
    if (row.added && !ADDED_ROW_TYPES.includes(labels.type)) problems.push({ code: "added-row-type", rowId: row.id });
    const gap = row.amount - sum(labels.shares.map((s) => s.amount));
    if (gap !== 0) problems.push({ code: "shares-dont-add-up", rowId: row.id, gap });
    // Only money in can be linked, and never past its amount.
    const linked = row.amount - leftOnPayment(ledger, row.id, at);
    const over = linked - Math.max(0, row.amount);
    if (over > 0) problems.push({ code: "payment-over", rowId: row.id, over });
  }
  for (const row of ledger.rows) {
    const labels = ledger.labels[row.id];
    if (row.removed || labels?.type !== "Refund" || labels.refundOf === undefined) continue;
    const charge = at.row(labels.refundOf);
    if (!charge || charge.removed || effectiveLabels(ledger, charge).type !== "Spending") {
      problems.push({ code: "refund-of-gone-charge", rowId: row.id });
    } else if (charge.added) problems.push({ code: "refund-of-added-row", rowId: row.id });
  }
  for (const row of ledger.rows) {
    const over = sum(at.refundsOf(row.id).map((r) => r.amount)) - Math.max(0, -row.amount);
    if (over > 0) problems.push({ code: "refund-over", rowId: row.id, over });
  }
  const refs = allRefs(ledger);
  const shares = new Set(refs.map(refKey));
  for (const s of ledger.settlements) {
    if (!isCents(s.amount) || s.amount <= 0) problems.push({ code: "not-cents", where: `settlement of ${s.kind}` });
    // Settled, it needs its share: undoing a split after the share was paid back would leave the payback on nothing.
    if (!shares.has(refKey(s.share))) problems.push({ code: "settlement-on-gone-share", settlement: s });
    // Through a row the bank dropped, it counts nowhere. The sync leaves these (flagged on screen); a change never adds one.
    if ("rowId" in s.share && at.row(s.share.rowId)?.removed) problems.push({ code: "settlement-on-dropped-row", settlement: s });
    if (s.kind !== "link") continue;
    const payment = at.row(s.paymentRowId);
    if (!payment || payment.removed) problems.push({ code: "link-from-gone-payment", paymentRowId: s.paymentRowId });
    // Money in is one thing at a time: only a Payback's money pays shares back (never Income's or a Refund's too).
    else if (effectiveLabels(ledger, payment).type !== "Payback") problems.push({ code: "link-from-non-payback", paymentRowId: s.paymentRowId });
  }
  for (const ref of refs) {
    const over = at.settledOn(ref) - Math.max(0, owedOn(ledger, ref, at));
    if (over > 0) problems.push({ code: "share-over", share: ref, over });
  }
  return problems;
}
