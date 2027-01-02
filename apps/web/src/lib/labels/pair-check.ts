import type { Instant, Row, RowId } from "@tab/ledger";


import type { PairAmounts, SourceRow, TabState } from "./state";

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

/** A dropped side of a pair that waits: the pending row the bank dropped, and the side still here. */
function waitingSides(h: RowId, c: RowId, rows: ReadonlyMap<RowId, SourceRow>): { gone: SourceRow; live: SourceRow } | null {
  const hidden = rows.get(h);
  const counted = rows.get(c);
  if (!hidden || !counted || !waitsForPosted(hidden, counted) || (hidden.removed && counted.removed)) return null;
  return hidden.removed ? { gone: hidden, live: counted } : { gone: counted, live: hidden };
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
      // Only a pair that waits on a pending side the bank dropped (a pair you made; Tab's come apart at the sync), asked
      // on the side still here: with both sides dropped there's none to ask on. A posted row the bank took back is the
      // pairing run's to sort out.
      const sides = waitingSides(h, c, rows);
      const at = sides?.gone.removedAt;
      if (!sides || !at || kept?.dropped) continue;
      checks[sides.live.id] = { ...amounts, dropped: { rowId: sides.gone.id, at } };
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
 * whose pending side the bank dropped once it has waited `DROPPED_WAIT_DAYS` since the drop, unless the pending pick
 * (E4, `picks`: posted row → the pending rows it could be) asks which posted row that pending row became.
 */
export function pairChecks(state: TabState, now: Instant, picks: Readonly<Record<RowId, readonly RowId[]>> = {}): Record<RowId, PairCheck> {
  const today = Date.parse(now);
  const asked = new Set(Object.values(picks).flat());
  return Object.fromEntries(
    Object.entries(pairQuestions(state)).filter(([, q]) => !q.dropped || (!asked.has(q.dropped.rowId) && today - Date.parse(q.dropped.at) >= DROPPED_WAIT_MS)),
  );
}

/**
 * For each open pending pick (E4, `picks`: posted row → the pending rows it could be), the pairs that count twice while
 * it asks (D15): a pending option that's the dropped, hidden side of a pair the sync turned around, with the side still
 * here that counts its money. A pair not turned (the side still here hidden), or with both sides dropped, counts only
 * on the posted row, so it isn't one. The one rule the "counts twice" mark (`countsTwice`) and the pick card's words read.
 */
export function twicePairs(state: TabState, picks: Readonly<Record<RowId, readonly RowId[]>>): Record<RowId, { pending: RowId; live: RowId }[]> {
  const rows = new Map(state.ledger.rows.map((r) => [r.id, r]));
  const liveOf = new Map<RowId, RowId>();
  for (const [h, c] of Object.entries(state.pairs)) {
    const sides = waitingSides(h, c, rows);
    if (sides && sides.gone.id === h) liveOf.set(h, sides.live.id);
  }
  const out: Record<RowId, { pending: RowId; live: RowId }[]> = {};
  for (const [p, options] of Object.entries(picks)) {
    const pairs = options.flatMap((d) => {
      const live = liveOf.get(d);
      return live ? [{ pending: d, live }] : [];
    });
    if (pairs.length > 0) out[p] = pairs;
  }
  return out;
}

/**
 * Each row counted on both sides of a question until you answer it, so the double is never silent (D15): every row of
 * a tie, and each pick's posted row with the side still here of each pair `twicePairs` finds. One mark, "counts twice".
 */
export function countsTwice(state: TabState, picks: Readonly<Record<RowId, readonly RowId[]>>): Set<RowId> {
  const out = new Set<RowId>();
  for (const [rowId, matches] of Object.entries(state.ties)) [rowId, ...matches].forEach((id) => out.add(id));
  for (const [p, pairs] of Object.entries(twicePairs(state, picks))) [p, ...pairs.map((x) => x.live)].forEach((id) => out.add(id));
  return out;
}

/** The pending picks a screen asks (`pendingToPick`), less those on a posted row from before your start date, which are never asked: the one set every reader takes (To review, the week's card's hold-back, drafts). */
export function askedPicks(state: TabState, picks: readonly { postedRowId: RowId; pendingRowIds: RowId[] }[]): Record<RowId, RowId[]> {
  const recent = new Set(state.ledger.rows.filter((r) => !r.beforeTab).map((r) => r.id));
  return Object.fromEntries(picks.filter((q) => recent.has(q.postedRowId)).map((q) => [q.postedRowId, q.pendingRowIds]));
}

/** The rows a pending pick reads (`picks`: posted row → the pending rows it could be), with each pending row's pair, so a screen's slice holds what its card says counts twice. */
export function pickRows(state: TabState, picks: Readonly<Record<RowId, readonly RowId[]>>): Record<RowId, RowId[]> {
  const partner = new Map<RowId, RowId>();
  for (const [h, c] of Object.entries(state.pairs)) {
    partner.set(h, c);
    partner.set(c, h);
  }
  return Object.fromEntries(Object.entries(picks).map(([p, pending]) => [p, pending.flatMap((d) => [d, ...(partner.has(d) ? [partner.get(d) as RowId] : [])])]));
}
