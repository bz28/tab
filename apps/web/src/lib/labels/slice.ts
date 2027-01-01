/**
 * A slice of your state: the rows one screen shows, and everything their
 * numbers read, so the screen gets only those, never your whole history.
 *
 * The seeds are the rows a screen is about (To review's cards, Activity's
 * page, a row's own screen). The slice holds them, every row one step from
 * them (the other side of a pair, a match to pick, the pending rows a posted
 * one could be, a refund and its charge, the payments linked to their shares
 * and the purchases a payment pays back, what came loose), and the refunds
 * of those, with every label, settlement and mark on any of them, and the
 * rows the bank dropped that those settlements go through. Your
 * people, categories, accounts and starting balances are small and always
 * whole.
 *
 * What that buys, and what the slice tests pin: for every seed and every row
 * one step from it, the ledger answers the same on the slice as on the whole
 * state (its labels, what's owed and settled on each share, "$X left", its
 * refunds, its fingerprint for drafts, how To review's drafts plan on it).
 * Anything that adds up every row (totals, owed to you, a person's card,
 * every purchase) is worked out on the server from the whole state, never
 * from a slice. Pure: no clock, no I/O.
 */
import type { RowId, Settlement } from "@tab/ledger";

import { settlementKey, type TabState } from "./state";

/** Each row's neighbours, worked out once over the whole state: one pass, not a scan per seed. */
export function neighbourIndex(state: TabState, more: Record<RowId, readonly RowId[]> = {}): (rowId: RowId) => RowId[] {
  const near = new Map<RowId, Set<RowId>>();
  const join = (a: RowId, b: RowId) => {
    if (a === b) return;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const set = near.get(x);
      if (set) set.add(y);
      else near.set(x, new Set([y]));
    }
  };
  for (const [hidden, counted] of Object.entries(state.pairs)) join(hidden, counted);
  for (const [rowId, matches] of Object.entries(state.ties)) for (const m of matches) join(rowId, m);
  for (const [rowId, rows] of Object.entries(more)) for (const r of rows) join(rowId, r);
  for (const [rowId, labels] of Object.entries(state.ledger.labels)) if (labels.refundOf) join(rowId, labels.refundOf);
  for (const s of state.ledger.settlements) if (s.kind === "link" && "rowId" in s.share) join(s.paymentRowId, s.share.rowId);
  for (const [rowId, items] of Object.entries(state.loose)) {
    for (const item of items) {
      if (item.kind === "refund") join(rowId, item.of);
      else if ("rowId" in item.share) join(rowId, item.share.rowId);
    }
  }
  return (rowId) => [...(near.get(rowId) ?? [])];
}

/** The rows of a slice: the seeds, one step from them, and the refunds of all of those. */
export function sliceRows(state: TabState, seeds: Iterable<RowId>, more: Record<RowId, readonly RowId[]> = {}): Set<RowId> {
  const next = neighbourIndex(state, more);
  const rows = new Set<RowId>();
  for (const id of seeds) {
    rows.add(id);
    for (const n of next(id)) rows.add(n);
  }
  // A refund of a row in the slice shrinks its shares: what's owed on it reads it.
  const refundOf = new Map<RowId, RowId[]>();
  for (const r of state.ledger.rows) {
    const of = state.ledger.labels[r.id]?.refundOf;
    if (of) refundOf.set(of, [...(refundOf.get(of) ?? []), r.id]);
  }
  for (const id of [...rows]) for (const r of refundOf.get(id) ?? []) rows.add(r);
  // A payment linked to a starting balance: the balance is always whole, so is what pays it.
  for (const s of state.ledger.settlements) if (s.kind === "link" && "startingBalanceId" in s.share) rows.add(s.paymentRowId);
  // A row the bank dropped that a settlement on these rows goes through: it's what says that settlement counts nowhere
  // (`settlementCounts`; a row left out of the slice would read as one that counts).
  const dropped = new Set(state.ledger.rows.flatMap((r) => (r.removed ? [r.id] : [])));
  if (dropped.size > 0) {
    for (const s of state.ledger.settlements) {
      const ends = [...("rowId" in s.share ? [s.share.rowId] : []), ...(s.kind === "link" ? [s.paymentRowId] : [])];
      if (ends.some((id) => rows.has(id))) for (const id of ends) if (dropped.has(id)) rows.add(id);
    }
  }
  return rows;
}

const pick = <T>(record: Record<RowId, T>, keep: (id: RowId) => boolean): Record<RowId, T> =>
  Object.fromEntries(Object.entries(record).filter(([id]) => keep(id)));

/** Your state with only these rows (`sliceRows`) and what's on them. */
export function sliceOf(state: TabState, rows: ReadonlySet<RowId>): TabState {
  const has = (id: RowId) => rows.has(id);
  const touches = (s: Settlement) => ("rowId" in s.share ? has(s.share.rowId) : true) || (s.kind === "link" && has(s.paymentRowId));
  const settlements = state.ledger.settlements.filter(touches);
  const kept = new Set(settlements.map(settlementKey));
  return {
    ...state,
    ledger: {
      ...state.ledger,
      rows: state.ledger.rows.filter((r) => has(r.id)),
      labels: pick(state.ledger.labels, has),
      settlements,
    },
    reviewed: pick(state.reviewed, has),
    notes: pick(state.notes, has),
    pairs: Object.fromEntries(Object.entries(state.pairs).filter(([h, c]) => has(h) || has(c))),
    apart: pick(state.apart, has),
    pairKept: pick(state.pairKept, has),
    pairedOver: pick(state.pairedOver, has),
    landed: pick(state.landed, has),
    ties: pick(state.ties, has),
    loose: pick(state.loose, has),
    settledAt: Object.fromEntries(Object.entries(state.settledAt).filter(([key]) => kept.has(key))),
  };
}

/**
 * Two slices as one, `newer` read after `older` (Activity's next page on the page before it): `newer` is what's
 * true for every row it holds, so what `older` says about those rows (a label, a settlement on them, a mark) goes,
 * and the rest of `older` stays. Your people, categories and the rest of what's always whole are `newer`'s. Rows keep
 * your history's one order (`place`, each row's place in it, from the server), which the ledger's "oldest first" reads.
 */
export function mergeSlices(older: TabState, newer: TabState, place: (rowId: RowId) => number): TabState {
  const fresh = new Set(newer.ledger.rows.map((r) => r.id));
  const has = (id: RowId) => fresh.has(id);
  const old = (id: RowId) => !fresh.has(id);
  // A settlement that touches a row `newer` holds is `newer`'s to say; one on a starting balance only, too (always whole).
  const stale = (s: Settlement) => ("rowId" in s.share ? has(s.share.rowId) : true) || (s.kind === "link" && has(s.paymentRowId));
  const settlements = [...older.ledger.settlements.filter((s) => !stale(s)), ...newer.ledger.settlements];
  const keep = <T>(a: Record<RowId, T>, b: Record<RowId, T>) => ({ ...pick(a, old), ...b });
  return {
    ...newer,
    ledger: {
      ...newer.ledger,
      rows: [...older.ledger.rows.filter((r) => old(r.id)), ...newer.ledger.rows].sort((a, b) => place(a.id) - place(b.id)),
      labels: keep(older.ledger.labels, newer.ledger.labels),
      settlements,
    },
    reviewed: keep(older.reviewed, newer.reviewed),
    notes: keep(older.notes, newer.notes),
    pairs: { ...Object.fromEntries(Object.entries(older.pairs).filter(([h, c]) => old(h) && old(c))), ...newer.pairs },
    apart: keep(older.apart, newer.apart),
    pairKept: keep(older.pairKept, newer.pairKept),
    pairedOver: keep(older.pairedOver, newer.pairedOver),
    landed: keep(older.landed, newer.landed),
    ties: keep(older.ties, newer.ties),
    loose: keep(older.loose, newer.loose),
    settledAt: { ...older.settledAt, ...newer.settledAt },
  };
}
