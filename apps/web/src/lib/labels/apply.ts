/**
 * The one write path, as pure functions: plan a change, check every rule on
 * the result, and turn it into patches (before and after, exactly). Undo
 * writes an entry's befores back, and is checked the same way. The server
 * runs these inside one database transaction and writes the patches with a
 * history row; nothing else writes labels.
 */
import { check, effectiveLabels, findRow, type Instant } from "@tab/ledger";

import { plan, withFreshTies, type Change, type PlanContext, type Planned } from "./changes";
import { deepEqual, diff, keepApart, readSlot, settlementKey, sortSettlements, writeSlot, type Loose, type Patch, type TabState } from "./state";
import { problemWords } from "./words";

/** What a change did, in words and in patches. */
export interface Entry {
  what: string;
  before: string;
  after: string;
  entityId: string;
  rowId?: string;
  patches: Patch[];
}

export type Outcome =
  | { ok: true; state: TabState; entry: Entry | null; loose: Loose[] }
  | { ok: false; error: string };

/** A broken rule outside the money math: `key` says exactly what it's about (ids, never names), `words` what to tell you. */
export interface Invalid {
  key: string;
  words: string;
}

/**
 * What must hold besides the money math: everything a label points at is
 * still there, and a pair still hides its money exactly once (rule 5: both
 * rows still there and not dropped by the bank, the hidden row a Transfer,
 * and so is the counted one when the money went between your accounts; and
 * each row in one pair at most).
 */
export function invalid(state: TabState): Invalid[] {
  const problems: Invalid[] = [];
  const ids = new Set(state.categories.map((c) => c.id));
  for (const c of state.categories) {
    if (c.mergedInto) {
      // A merged category is out of every list, so where it sat doesn't matter.
      if (!ids.has(c.mergedInto)) problems.push({ key: `merged-into-gone:${c.id}`, words: `${c.name} is merged into a category that's gone` });
      continue;
    }
    if (c.parentId) {
      const parent = state.categories.find((p) => p.id === c.parentId);
      if (!parent || parent.mergedInto) problems.push({ key: `parent-gone:${c.id}`, words: `${c.name}'s parent is gone` });
      else if (parent.parentId) problems.push({ key: `nested-twice:${c.id}`, words: "Categories nest one level deep" });
    }
  }
  for (const row of state.ledger.rows) {
    const id = effectiveLabels(state.ledger, row).categoryId;
    if (id && !ids.has(id)) problems.push({ key: `row-category-gone:${row.id}`, words: `${row.name} uses a category that's gone` });
  }
  for (const [name, id] of Object.entries(state.bankMap)) {
    if (id && !ids.has(id)) problems.push({ key: `bank-category-gone:${name}`, words: "A bank category points at a category that's gone" });
  }
  const people = new Set(state.ledger.people.map((p) => p.id));
  for (const b of state.ledger.startingBalances) {
    if (!people.has(b.person)) problems.push({ key: `balance-person-gone:${b.id}`, words: "A starting balance belongs to someone who's gone" });
  }
  // A row is in one pair at most: hidden once, or counted once, never both.
  const uses = counts([...Object.keys(state.pairs), ...Object.values(state.pairs)]);
  for (const [rowId, n] of uses) {
    if (n > 1) problems.push({ key: `pair-row-twice:${rowId}`, words: "One of those rows is paired already: unpair it first" });
  }
  for (const [hiddenId, countedId] of Object.entries(state.pairs)) {
    const hidden = findRow(state.ledger, hiddenId);
    const counted = findRow(state.ledger, countedId);
    if (!hidden || !counted || hidden.removed || counted.removed) {
      problems.push({ key: `pair-row-gone:${hiddenId}`, words: "A pair points at a row the bank dropped: unpair it first" });
      continue;
    }
    const isTransfer = (row: typeof hidden) => effectiveLabels(state.ledger, row).type === "Transfer";
    if (!isTransfer(hidden) || (hidden.amount * counted.amount < 0 && !isTransfer(counted))) {
      problems.push({ key: `pair-counts:${hiddenId}`, words: `${hidden.name} is paired as the same money as ${counted.name}: unpair it first` });
    }
  }
  return problems;
}

/** How many times each key appears. */
function counts(keys: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

/** The first item whose key appears more often after than before: a problem the change added. */
function addedOne<T>(before: T[], after: T[], key: (t: T) => string): T | undefined {
  const had = counts(before.map(key));
  const seen = new Map<string, number>();
  return after.find((t) => {
    const k = key(t);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return n > (had.get(k) ?? 0);
  });
}

/**
 * Settlements made by this change get a time (in order, a millisecond apart),
 * so newest-first stays exact; and labels are written one way only (a false
 * flag is the same as none), so what's stored reads back exactly.
 */
function stamp(state: TabState, at: Instant): TabState {
  const labels = Object.fromEntries(
    Object.entries(state.ledger.labels).map(([id, l]) => {
      const tidy = { ...l };
      if (!tidy.restIsIncome) delete tidy.restIsIncome;
      if (!tidy.toConfirm) delete tidy.toConfirm;
      if (tidy.refundOf === undefined) delete tidy.refundOf;
      return [id, tidy];
    }),
  );
  const settledAt: Record<string, Instant> = {};
  let i = 0;
  const base = Date.parse(at);
  for (const s of state.ledger.settlements) {
    const key = settlementKey(s);
    settledAt[key] = state.settledAt[key] ?? new Date(base + i++).toISOString();
  }
  return { ...state, settledAt, ledger: { ...state.ledger, labels, settlements: sortSettlements(state.ledger.settlements, settledAt) } };
}

/**
 * The checks every change and undo must pass before anything is written: it
 * may not add a problem (counted: a second copy of one
 * already there is added too). One already there (the bank dropped a payment that
 * had links) is flagged elsewhere and doesn't block every other change.
 */
function refusal(before: TabState, next: TabState): string | null {
  const added = addedOne(invalid(before), invalid(next), (p) => p.key);
  if (added) return added.words;
  // A ledger problem names exactly what it's about; two links from one dropped payment are two of the same, so count them.
  const broken = addedOne(check(before.ledger), check(next.ledger), (p) => JSON.stringify(p));
  return broken ? problemWords(broken) : null;
}

export interface ApplyContext extends PlanContext {
  at: Instant;
}

/**
 * Ties follow every change: whatever changed a row's labels, pair or kept-apart
 * rows can make or end a tie, so the ties of those rows (and rows tied to them)
 * are brought up to date with the change, never left stale for the pick card.
 */
function withTiesAround(before: TabState, next: TabState): TabState {
  const rows = diff(before, next).flatMap((p) => {
    if (p.slot.k !== "labels" && p.slot.k !== "pair" && p.slot.k !== "apart") return [];
    return [p.slot.rowId, ...[p.before, p.after].filter((v): v is string => p.slot.k === "pair" && typeof v === "string")];
  });
  return rows.length > 0 ? withFreshTies(next, rows) : next;
}

/** The one write path. Every change goes through here; one that changes nothing writes no history. */
export function applyChange(state: TabState, change: Change, ctx: ApplyContext): Outcome {
  const planned: Planned | string = plan(state, change, ctx);
  if (typeof planned === "string") return { ok: false, error: planned };
  const next = stamp(withTiesAround(state, planned.next), ctx.at);
  const patches = diff(state, next);
  if (patches.length === 0) return { ok: true, state, entry: null, loose: [] };
  const problem = refusal(state, next);
  if (problem) return { ok: false, error: problem };
  const { what, before, after, entityId, rowId } = planned;
  return { ok: true, state: next, entry: { what, before, after, entityId, ...(rowId ? { rowId } : {}), patches }, loose: planned.loose };
}

/** Whether patches can still be undone: everything they touched is still as they left it. */
export function canUndo(state: TabState, patches: Patch[]): boolean {
  return patches.length > 0 && patches.every((p) => deepEqual(readSlot(state, p.slot), p.after));
}

/**
 * Puts back exactly what `entry` changed, as a new entry of its own (checked
 * like any change). Undoing a pair Tab made on its own (`madeByTab`) is
 * unpairing it by hand: the two rows are also kept apart, so the next sync
 * doesn't pair them again (D7).
 */
export function undoEntry(state: TabState, entry: Pick<Entry, "what" | "before" | "after" | "entityId" | "rowId" | "patches">, madeByTab = false): Outcome {
  if (entry.patches.length === 0) return { ok: false, error: "There's nothing to undo" };
  if (!canUndo(state, entry.patches)) return { ok: false, error: "This changed again since: undo the newer change first" };
  let next = state;
  for (const p of [...entry.patches].reverse()) next = writeSlot(next, p.slot, p.before);
  if (madeByTab) {
    for (const p of entry.patches) {
      if (p.slot.k === "pair" && p.before === undefined && typeof p.after === "string") next = keepApart(next, p.slot.rowId, p.after);
    }
  }
  next = withTiesAround(state, next);
  const problem = refusal(state, next);
  if (problem) return { ok: false, error: problem };
  const what = entry.what.startsWith("Undid: ") ? entry.what.slice("Undid: ".length) : `Undid: ${entry.what}`;
  return {
    ok: true,
    state: next,
    entry: { what, before: entry.after, after: entry.before, entityId: entry.entityId, ...(entry.rowId ? { rowId: entry.rowId } : {}), patches: diff(state, next) },
    loose: [],
  };
}
