import { indexLedger, type RowId } from "@tab/ledger";

import type { PairAmounts, TabState } from "./state";

/**
 * Pairs to look at again: two rows paired as the same money whose amounts came to differ (the bank sent a new version
 * of one side, or a pending row posted at another amount), and that you haven't kept at exactly these amounts: hidden
 * row → the two amounts now. A pair is made only at the same amount, so a difference means the evidence changed; Tab
 * keeps the pair (so the money never counts twice) and asks, never deciding on its own: Keep paired (`keepPair`) or Not
 * the same money (`unpair`). Derived on every read, never stored, like ties: a new amount on either side asks again.
 */
export function pairChecks(state: TabState): Record<RowId, PairAmounts> {
  const at = indexLedger(state.ledger);
  const checks: Record<RowId, PairAmounts> = {};
  for (const [h, c] of Object.entries(state.pairs)) {
    const hidden = at.row(h);
    const counted = at.row(c);
    // A side the bank dropped is the pairing run's to sort out, not a question about amounts.
    if (!hidden || !counted || hidden.removed || counted.removed) continue;
    if (Math.abs(hidden.amount) === Math.abs(counted.amount)) continue;
    const kept = state.pairKept[h];
    if (kept && kept.hidden === hidden.amount && kept.counted === counted.amount) continue;
    checks[h] = { hidden: hidden.amount, counted: counted.amount };
  }
  return checks;
}
