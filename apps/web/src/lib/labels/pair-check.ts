import type { Instant, Row, RowId } from "@tab/ledger";

import { couldPostAs } from "@/lib/server/plaid/pending-match";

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

/** A row's day as the pending rule reads it: when you bought it if the bank says, else when it posted. */
const ruleDay = (r: SourceRow) => r.authorizedDate ?? r.postedDate;

/**
 * Posted rows already here that a pending row you paired, and the bank dropped, could have posted as (D15): posted row →
 * the dropped rows it could be. Derived on every read, like ties. A candidate passes the pending rule's own test
 * (`couldPostAs`: the same account, 0 to 5 days after, the pending amount up to a tip more), whatever its words, and
 * isn't already another pending row's posted row (`postedFrom`: the bank named it, or a carry moved labels onto it), in a
 * pair, a row you added, from before your start date, or one you said it isn't (`apart`). Labels you set on it
 * yourself keep it a candidate. A posted row the sync carried the
 * pending row's labels to took its place in the pair, so the dropped row isn't waiting any more. While one is open,
 * both count (as a tie leaves both counting until you pick), each marked (`countsTwice`), and To review asks on the
 * posted row: it posted as this one (`postedAs`), or not this one (`notPostedAs`).
 */
export function postedCandidates(state: TabState): Record<RowId, RowId[]> {
  const rows = new Map(state.ledger.rows.map((r) => [r.id, r]));
  const paired = new Set([...Object.keys(state.pairs), ...Object.values(state.pairs)]);
  const out: Record<RowId, RowId[]> = {};
  for (const [h, c] of Object.entries(state.pairs)) {
    const gone = waitingSides(h, c, rows)?.gone;
    if (!gone?.accountId) continue;
    for (const p of state.ledger.rows) {
      if (p.pending || p.removed || p.added || p.beforeTab || p.postedFrom || !p.accountId || paired.has(p.id)) continue;
      if (state.apart[gone.id]?.includes(p.id) || state.apart[p.id]?.includes(gone.id)) continue;
      const as = (r: SourceRow) => ({ accountId: r.accountId ?? "", day: ruleDay(r), amountCents: r.amount });
      if (couldPostAs(as(gone), as(p))) out[p.id] = [...(out[p.id] ?? []), gone.id];
    }
  }
  return out;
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
 * whose pending side the bank dropped once it has waited `DROPPED_WAIT_DAYS` since the drop, unless a question about
 * what it posted as is shown (`asked`, from `postedQuestions`).
 */
export function pairChecks(state: TabState, now: Instant, asked: ReadonlySet<RowId> = new Set()): Record<RowId, PairCheck> {
  const today = Date.parse(now);
  return Object.fromEntries(
    Object.entries(pairQuestions(state)).filter(([, q]) => !q.dropped || (!asked.has(q.dropped.rowId) && today - Date.parse(q.dropped.at) >= DROPPED_WAIT_MS)),
  );
}

/**
 * The questions about what a dropped pending row posted as that are shown, worked out in one place for every reader
 * (To review, the week's card, the marks): this PR's on each candidate posted row (`postedCandidates`) that the
 * pending pick (E4, `picks`) doesn't ask about, and E4's own. `asked`: the dropped rows one of them asks about (E4
 * only when its options include the row).
 */
export function postedQuestions(state: TabState, picks: Readonly<Record<RowId, readonly RowId[]>>): { postedAs: Record<RowId, RowId[]>; asked: Set<RowId> } {
  const postedAs = Object.fromEntries(Object.entries(postedCandidates(state)).filter(([p]) => !picks[p]));
  const asked = new Set([...Object.values(postedAs).flat(), ...Object.values(picks).flat()]);
  return { postedAs, asked };
}

/**
 * Rows that count on both sides of a question until you answer it, so the double is never silent (D15, as a tie
 * leaves both counting): every row of a tie, and of a question about what a dropped pending row posted as (`posted`:
 * posted row → dropped rows it could be, this PR's and the pending pick's, E4) the posted row and the side still here of
 * the pair the dropped row waits in. Each shows the same mark ("counts twice?").
 */
export function countsTwice(state: TabState, posted: Record<RowId, readonly RowId[]>): Set<RowId> {
  const rows = new Map(state.ledger.rows.map((r) => [r.id, r]));
  const out = new Set<RowId>();
  for (const [rowId, matches] of Object.entries(state.ties)) [rowId, ...matches].forEach((id) => out.add(id));
  const liveOf = new Map<RowId, RowId>();
  for (const [h, c] of Object.entries(state.pairs)) {
    const sides = waitingSides(h, c, rows);
    // Only where the side still here counts (the dropped row hidden behind it): a pair the sync couldn't turn counts
    // nowhere but on the posted row, so nothing counts twice.
    if (sides && sides.gone.id === h) liveOf.set(sides.gone.id, sides.live.id);
  }
  for (const [p, dropped] of Object.entries(posted)) {
    const lives = dropped.flatMap((d) => liveOf.get(d) ?? []);
    if (lives.length === 0) continue;
    out.add(p);
    lives.forEach((id) => out.add(id));
  }
  return out;
}

/** The rows a posted-as question reads (`postedCandidates`): posted row → the dropped rows it could be and the side still here of each one's pair, so a screen's slice holds the whole question. */
export function postedRows(state: TabState, posted: Record<RowId, readonly RowId[]>): Record<RowId, RowId[]> {
  const partner = new Map<RowId, RowId>();
  for (const [h, c] of Object.entries(state.pairs)) {
    partner.set(h, c);
    partner.set(c, h);
  }
  return Object.fromEntries(Object.entries(posted).map(([p, dropped]) => [p, dropped.flatMap((d) => [d, ...(partner.has(d) ? [partner.get(d) as RowId] : [])])]));
}
