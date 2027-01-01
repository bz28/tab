import { daysBetween, NEW_YORK, purchaseDate, type Instant, type Row, type RowId } from "@tab/ledger";

import type { PairAmounts, TabState } from "./state";

/**
 * How long a pair you made on a pending row the bank dropped waits for its posted row before Tab asks (D15): a
 * pending charge posts or drops within days, and its posted row nearly always arrives in the same sync as the drop, so
 * a week after the drop with nothing carried means it never went through (docs/decisions/2027-01-01_dropped_pending_pairs.md).
 */
export const DROPPED_WAIT_DAYS = 7;
const DROPPED_WAIT_MS = DROPPED_WAIT_DAYS * 24 * 60 * 60 * 1000;

/**
 * A pair that waits for its posted row: a side is a pending row the bank dropped, and no side is a posted row it took
 * back. Kept when you made it (the sync takes Tab's own apart, `runPairingIn`), and it moves to the posted row when the
 * sync carries the pending row's labels there; if nothing posts, Tab asks (`pairQuestions`).
 */
export function waitsForPosted(hidden: Row, counted: Row): boolean {
  const waits = (r: Row) => !r.removed || r.pending;
  return (hidden.removed === true || counted.removed === true) && waits(hidden) && waits(counted);
}

/** Plaid: a pending transaction posts "typically … one to five business days", "up to fourteen days in rare situations". */
const POSTED_WITHIN_DAYS = 14;

/**
 * Whether a posted row already here could be what a pending row the bank dropped became, whether or not the pending
 * rule can tell (it needs the same merchant words, a day or five, and an amount up to a tip more): a current posted row
 * on the same account, the same way, from its day to 14 days after. While one is, the dropped row's money may already
 * count there, so Tab doesn't hand it to another row too (`turnPair`, D15): it waits, as it would for the pick (E4).
 */
export function mayHavePosted(rows: readonly Row[], dropped: Row): boolean {
  const day = purchaseDate(dropped, NEW_YORK);
  return rows.some((r) => {
    if (r.id === dropped.id || r.accountId !== dropped.accountId || r.pending || r.removed || r.amount * dropped.amount <= 0) return false;
    const after = daysBetween(day, purchaseDate(r, NEW_YORK));
    return after >= 0 && after <= POSTED_WITHIN_DAYS;
  });
}

/** A question about a pair: its two amounts now, the pair it's about, and, when that's the question, the side the bank dropped. */
export interface PairCheck extends PairAmounts {
  /** The pair's hidden row: how the pair is named (Keep paired and Not the same money take it). */
  hiddenRowId: RowId;
  /** The pending side the bank dropped and never posted, and when it dropped it (D15). None: the amounts came to differ (D14). */
  dropped?: { rowId: RowId; at: Instant };
}

/**
 * Every pair Tab has a question about, by the row the question sits on, whether or not it's time to ask it yet. An
 * answer to any of them stands (`keepPair`, a draft's answer); what To review and a row's screen show is `pairChecks`.
 * - The amounts came to differ (D14): two rows paired as the same money, one of which the bank sent again at another
 *   amount (a new version, or a pending row posting at another amount), not kept at exactly these amounts. On the
 *   hidden row.
 * - A side never went through (D15): a pair you made by hand on a pending row the bank dropped waits for its posted row
 *   (the sync keeps it, `runPairingIn`); if the row never posts, nothing would ever ask. On the side that's still here,
 *   the one a screen lists, until you answer (`pairKept` with `dropped`).
 * Derived on every read, never stored, like ties: a new amount on either side asks again.
 */
export function pairQuestions(state: TabState): Record<RowId, PairCheck> {
  const rows = new Map(state.ledger.rows.map((r) => [r.id, r]));
  const checks: Record<RowId, PairCheck> = {};
  for (const [h, c] of Object.entries(state.pairs)) {
    const hidden = rows.get(h);
    const counted = rows.get(c);
    // A side replaced by a new version its pair didn't move to is the pairing run's to sort out.
    if (!hidden || !counted) continue;
    const kept = state.pairKept[h];
    const amounts = { hiddenRowId: h, hidden: hidden.amount, counted: counted.amount };
    if (hidden.removed || counted.removed) {
      // Only a pair that waits on a pending side the bank dropped (a pair you made; Tab's come apart at the sync). A
      // posted row the bank took back is the pairing run's to sort out.
      // Asked on the side still here: with both sides dropped, there's none to ask on, and nothing counts either way.
      if (!waitsForPosted(hidden, counted) || (hidden.removed && counted.removed) || kept?.dropped) continue;
      const gone = hidden.removed ? hidden : counted;
      const live = gone === hidden ? counted : hidden;
      if (!gone.removedAt) continue;
      checks[live.id] = { ...amounts, dropped: { rowId: gone.id, at: gone.removedAt } };
      continue;
    }
    if (Math.abs(hidden.amount) === Math.abs(counted.amount)) continue;
    if (kept && kept.hidden === hidden.amount && kept.counted === counted.amount) continue;
    checks[h] = amounts;
  }
  return checks;
}

/**
 * The questions To review and a row's screen ask `now` (`pairQuestions`): a pair whose amounts differ at once; a pair
 * whose pending side the bank dropped once it has waited `DROPPED_WAIT_DAYS` since the drop with no posted row.
 */
export function pairChecks(state: TabState, now: Instant): Record<RowId, PairCheck> {
  const today = Date.parse(now);
  return Object.fromEntries(Object.entries(pairQuestions(state)).filter(([, q]) => !q.dropped || today - Date.parse(q.dropped.at) >= DROPPED_WAIT_MS));
}
