/**
 * The one write path, as pure functions: plan a change, check every rule on
 * the result, and turn it into patches (before and after, exactly). Undo
 * writes an entry's befores back, and is checked the same way. The server
 * runs these inside one database transaction and writes the patches with a
 * history row; nothing else writes labels.
 */
import { check, effectiveLabels, findRow, type Instant } from "@tab/ledger";

import { plan, type Change, type PlanContext, type Planned } from "./changes";
import { deepEqual, diff, readSlot, settlementKey, sortSettlements, writeSlot, type Loose, type Patch, type TabState } from "./state";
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

/**
 * What must hold besides the money math: everything a label points at is
 * still there, and a pair still hides its money (rule 5: the hidden row is a
 * Transfer, and so is the counted one when the money went between your
 * accounts). Returns every problem, in words.
 */
export function invalid(state: TabState): string[] {
  const problems: string[] = [];
  const ids = new Set(state.categories.map((c) => c.id));
  for (const c of state.categories) {
    if (c.mergedInto) {
      // A merged category is out of every list, so where it sat doesn't matter.
      if (!ids.has(c.mergedInto)) problems.push(`${c.name} is merged into a category that's gone`);
      continue;
    }
    if (c.parentId) {
      const parent = state.categories.find((p) => p.id === c.parentId);
      if (!parent || parent.mergedInto) problems.push(`${c.name}'s parent is gone`);
      else if (parent.parentId) problems.push("Categories nest one level deep");
    }
  }
  for (const row of state.ledger.rows) {
    const id = effectiveLabels(state.ledger, row).categoryId;
    if (id && !ids.has(id)) problems.push(`${row.name} uses a category that's gone`);
  }
  for (const id of Object.values(state.bankMap)) if (id && !ids.has(id)) problems.push("A bank category points at a category that's gone");
  const people = new Set(state.ledger.people.map((p) => p.id));
  for (const b of state.ledger.startingBalances) if (!people.has(b.person)) problems.push("A starting balance belongs to someone who's gone");
  for (const [hiddenId, countedId] of Object.entries(state.pairs)) {
    const hidden = findRow(state.ledger, hiddenId);
    const counted = findRow(state.ledger, countedId);
    if (!hidden || !counted) {
      problems.push("A pair points at a row that's gone");
      continue;
    }
    const isTransfer = (row: typeof hidden) => effectiveLabels(state.ledger, row).type === "Transfer";
    if (!isTransfer(hidden) || (hidden.amount * counted.amount < 0 && !isTransfer(counted))) {
      problems.push(`${hidden.name} is paired as the same money as ${counted.name}: unpair it first`);
    }
  }
  return problems;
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

/** The checks every change and undo must pass before anything is written. */
/**
 * The checks every change and undo must pass before anything is written: it
 * may not add a problem. One already there (the bank dropped a payment that
 * had links) is flagged elsewhere and doesn't block every other change.
 */
function refusal(before: TabState, next: TabState): string | null {
  const had = new Set(invalid(before));
  const added = invalid(next).find((p) => !had.has(p));
  if (added) return added;
  const old = new Set(check(before.ledger).map((p) => JSON.stringify(p)));
  const broken = check(next.ledger).find((p) => !old.has(JSON.stringify(p)));
  return broken ? problemWords(broken) : null;
}

export interface ApplyContext extends PlanContext {
  at: Instant;
}

/** The one write path. Every change goes through here; one that changes nothing writes no history. */
export function applyChange(state: TabState, change: Change, ctx: ApplyContext): Outcome {
  const planned: Planned | string = plan(state, change, ctx);
  if (typeof planned === "string") return { ok: false, error: planned };
  const next = stamp(planned.next, ctx.at);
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

/** Puts back exactly what `entry` changed, as a new entry of its own (checked like any change). */
export function undoEntry(state: TabState, entry: Pick<Entry, "what" | "before" | "after" | "entityId" | "rowId" | "patches">): Outcome {
  if (entry.patches.length === 0) return { ok: false, error: "There's nothing to undo" };
  if (!canUndo(state, entry.patches)) return { ok: false, error: "This changed again since: undo the newer change first" };
  let next = state;
  for (const p of [...entry.patches].reverse()) next = writeSlot(next, p.slot, p.before);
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
