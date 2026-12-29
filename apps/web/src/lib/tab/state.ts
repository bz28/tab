/**
 * Everything the screens know, and the one write path that changes it.
 *
 * Rows are kept exactly as the bank sent them. Labels, categories, notes,
 * review marks and transfer picks sit on top, and `applyChange` is the only
 * way to change them: it writes a history entry (who, when, before, after)
 * every time, and `undo` uses that entry to put things back exactly.
 *
 * This module is pure: no clock, no storage. The client store (store.ts)
 * passes in who and when; PR 4 swaps that store for the database without
 * changing these shapes.
 */
import { formatCents } from "@/lib/money";

import {
  check,
  effectiveLabels,
  type Account,
  findRow,
  NEW_YORK,
  purchaseDate,
  retype,
  type CategoryId,
  type Instant,
  type Labels,
  type Ledger,
  type LocalDate,
  type Row,
  type RowId,
  type RowType,
} from "@tab/ledger";

export const categoryColors = ["blue", "purple", "green", "amber", "red", "pink", "teal", "gray"] as const;
export type CategoryColor = (typeof categoryColors)[number];

/** One of your categories. Nested at most one level: a parent has no parent. */
export interface Category {
  id: CategoryId;
  name: string;
  parentId: CategoryId | null;
  color: CategoryColor;
  /** Stays on old rows; gone from the picker. */
  archived: boolean;
  /** Merged into another category: its rows moved there, and it's gone from every list. */
  mergedInto?: CategoryId;
}

/** A row as the bank sent it, with the bank's own category words when it gave them (its guess). */
export interface SourceRow extends Row {
  bankCategory?: string | null | undefined;
}

export type Who = "user" | "rule" | "sync";

/** One piece of state a change touches. `undefined` means "not set". */
export type Slot =
  | { k: "labels"; rowId: RowId }
  | { k: "reviewed"; rowId: RowId }
  | { k: "note"; rowId: RowId }
  | { k: "pair"; rowId: RowId }
  | { k: "tie"; rowId: RowId }
  | { k: "category"; id: CategoryId }
  | { k: "bankMap"; name: string };

export interface Patch {
  slot: Slot;
  before: unknown;
  after: unknown;
}

export interface HistoryEntry {
  id: string;
  at: Instant;
  who: Who;
  /** What changed, in words: "Type", "Category", "Merged"… */
  what: string;
  /** Before and after, in words, as they read at the time. */
  before: string;
  after: string;
  patches: Patch[];
  /** Rows it's about, when it changed none of their labels (a row arriving from the bank). */
  rows?: RowId[];
  /** Set on an undo: the entry it put back. */
  undoes?: string;
}

export interface TabState {
  /** The day you connected. Rows before it are "before Tab": kept as the bank labeled them. */
  startDate: LocalDate;
  ledger: Omit<Ledger, "rows"> & { rows: SourceRow[] };
  accounts: Account[];
  categories: Category[];
  /** The bank's category words → yours. Applied to rows as they arrive. */
  bankMap: Record<string, CategoryId | null>;
  /** Rows you've checked (✓ Looks right, or any edit). */
  reviewed: Record<RowId, true>;
  notes: Record<RowId, string>;
  /** A bank row that's the same money as another row: hidden row → the row that counts. */
  pairs: Record<RowId, RowId>;
  /** A row with more than one possible match: you pick (never guessed). */
  ties: Record<RowId, RowId[]>;
  /** Oldest first. */
  history: HistoryEntry[];
}

export type Change =
  | { kind: "setType"; rowId: RowId; type: RowType }
  | { kind: "setCategory"; rowId: RowId; categoryId: CategoryId | null }
  | { kind: "setNote"; rowId: RowId; note: string }
  | { kind: "review"; rowId: RowId }
  | { kind: "pickTie"; rowId: RowId; pick: RowId | null }
  | { kind: "createCategory"; id: CategoryId; name: string; parentId: CategoryId | null; color: CategoryColor }
  | { kind: "renameCategory"; id: CategoryId; name: string }
  | { kind: "setParent"; id: CategoryId; parentId: CategoryId | null }
  | { kind: "setColor"; id: CategoryId; color: CategoryColor }
  | { kind: "archiveCategory"; id: CategoryId; archived: boolean }
  | { kind: "mergeCategory"; from: CategoryId; into: CategoryId }
  | { kind: "mapBankCategory"; name: string; categoryId: CategoryId | null };

export type Meta = { who: Who; at: Instant; id: string };
export type Outcome = { ok: true; state: TabState; entry: HistoryEntry | null } | { ok: false; error: string };

// ---------------------------------------------------------------- reading

export const activeCategories = (state: TabState) => state.categories.filter((c) => !c.mergedInto);
export const findCategory = (state: TabState, id: CategoryId | null | undefined) =>
  id ? state.categories.find((c) => c.id === id) : undefined;
export const categoryName = (state: TabState, id: CategoryId | null | undefined) =>
  findCategory(state, id)?.name ?? "No category";

/** The day a row happened: the purchase day if the bank gives one, else the day it posted. */
export const rowDate = (row: Row): LocalDate => purchaseDate(row, NEW_YORK);

export const isBeforeTab = (state: TabState, row: Row) => rowDate(row) < state.startDate;

// ---------------------------------------------------------------- slots

function read(state: TabState, slot: Slot): unknown {
  switch (slot.k) {
    case "labels":
      return state.ledger.labels[slot.rowId];
    case "reviewed":
      return state.reviewed[slot.rowId];
    case "note":
      return state.notes[slot.rowId];
    case "pair":
      return state.pairs[slot.rowId];
    case "tie":
      return state.ties[slot.rowId];
    case "category":
      return state.categories.find((c) => c.id === slot.id);
    case "bankMap":
      return slot.name in state.bankMap ? state.bankMap[slot.name] : undefined;
  }
}

function setKey<T>(record: Record<string, T>, key: string, value: T | undefined): Record<string, T> {
  const next = { ...record };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

function write(state: TabState, slot: Slot, value: unknown): TabState {
  switch (slot.k) {
    case "labels":
      return { ...state, ledger: { ...state.ledger, labels: setKey(state.ledger.labels, slot.rowId, value as Labels) } };
    case "reviewed":
      return { ...state, reviewed: setKey(state.reviewed, slot.rowId, value as true) };
    case "note":
      return { ...state, notes: setKey(state.notes, slot.rowId, value as string) };
    case "pair":
      return { ...state, pairs: setKey(state.pairs, slot.rowId, value as RowId) };
    case "tie":
      return { ...state, ties: setKey(state.ties, slot.rowId, value as RowId[]) };
    case "category": {
      const others = state.categories.filter((c) => c.id !== slot.id);
      const index = state.categories.findIndex((c) => c.id === slot.id);
      if (value === undefined) return { ...state, categories: others };
      const categories = [...state.categories];
      if (index === -1) categories.push(value as Category);
      else categories[index] = value as Category;
      return { ...state, categories };
    }
    case "bankMap":
      return { ...state, bankMap: setKey(state.bankMap, slot.name, value as CategoryId | null) };
  }
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

// ---------------------------------------------------------------- checks

/** The money rules a change would break, in words (`check` from the ledger). */
function brokenRule(before: TabState, after: TabState): string | null {
  const had = new Set(check(before.ledger).map((p) => JSON.stringify(p)));
  const added = check(after.ledger).find((p) => !had.has(JSON.stringify(p)));
  if (!added) return null;
  switch (added.code) {
    case "link-from-non-payback":
    case "share-over":
      return "Money is linked to this row. Unlink it first, then change it";
    case "refund-of-gone-charge":
      return "A refund points at this row. Change the refund first";
    default:
      return "That change would break the money math, so it wasn't saved";
  }
}

/** What must hold after every change, an undo included. */
function invalid(state: TabState, before: TabState): string | null {
  const ids = new Set(state.categories.map((c) => c.id));
  for (const c of state.categories) {
    if (c.mergedInto && !ids.has(c.mergedInto)) return `${c.name} is merged into a category that's gone`;
    if (c.parentId) {
      const parent = findCategory(state, c.parentId);
      if (!parent || parent.mergedInto) return `${c.name}'s parent is gone`;
      if (parent.parentId) return "Categories nest one level deep";
      // A live category sits under a live parent, or it would be in neither list.
      if (!c.archived && !c.mergedInto && parent.archived) {
        // Say what to do about the change that was made: archiving the parent, or bringing back the child.
        const parentWasLive = !findCategory(before, parent.id)?.archived;
        return parentWasLive
          ? `Move or archive the categories under ${parent.name} first`
          : `${parent.name} is archived. Bring it back first`;
      }
    }
  }
  for (const row of state.ledger.rows) {
    const id = effectiveLabels(state.ledger, row).categoryId;
    if (id && !ids.has(id)) return `${row.name} uses a category that's gone`;
  }
  for (const id of Object.values(state.bankMap)) if (id && !ids.has(id)) return "A bank category points at a category that's gone";
  return null;
}

function nameProblem(state: TabState, name: string, except?: CategoryId): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Give it a name";
  if (trimmed.length > 40) return "Keep the name under 40 characters";
  const taken = activeCategories(state).some((c) => c.id !== except && c.name.toLowerCase() === trimmed.toLowerCase());
  return taken ? `You already have ${trimmed}` : null;
}

// ---------------------------------------------------------------- the write path

type Plan = { what: string; before: string; after: string; writes: { slot: Slot; value: unknown }[] };

const typeWords = (type: RowType) => type;

/** The types that fit a row's direction: money out is Spending or a Transfer; money in can be any of the rest. */
export function typesFor(row: Row): RowType[] {
  return row.amount < 0 ? ["Spending", "Transfer"] : ["Income", "Payback", "Refund", "Transfer"];
}
const money = (cents: number) => formatCents(cents, "USD", { signed: true });

function plan(state: TabState, change: Change): Plan | string {
  const rowOf = (rowId: RowId) => findRow(state.ledger, rowId);
  const categoryOf = (id: CategoryId) => {
    const c = findCategory(state, id);
    return c && !c.mergedInto ? c : undefined;
  };

  switch (change.kind) {
    case "setType": {
      const row = rowOf(change.rowId);
      if (!row) return "That row isn't here";
      if (!typesFor(row).includes(change.type)) {
        return row.amount < 0 ? `Money out can't be ${change.type}` : `Money in can't be ${change.type}`;
      }
      const labels = effectiveLabels(state.ledger, row);
      return {
        what: "Type",
        before: typeWords(labels.type),
        after: typeWords(change.type),
        writes: [
          { slot: { k: "labels", rowId: row.id }, value: retype(labels, change.type) },
          { slot: { k: "reviewed", rowId: row.id }, value: true },
        ],
      };
    }
    case "setCategory": {
      const row = rowOf(change.rowId);
      if (!row) return "That row isn't here";
      if (change.categoryId && !categoryOf(change.categoryId)) return "That category isn't here";
      const labels = effectiveLabels(state.ledger, row);
      return {
        what: "Category",
        before: categoryName(state, labels.categoryId),
        after: categoryName(state, change.categoryId),
        writes: [
          { slot: { k: "labels", rowId: row.id }, value: { ...labels, categoryId: change.categoryId } },
          { slot: { k: "reviewed", rowId: row.id }, value: true },
        ],
      };
    }
    case "setNote": {
      if (!rowOf(change.rowId)) return "That row isn't here";
      const note = change.note.trim();
      if (note.length > 500) return "Keep the note under 500 characters";
      return {
        what: "Note",
        before: state.notes[change.rowId] ?? "none",
        after: note || "none",
        writes: [{ slot: { k: "note", rowId: change.rowId }, value: note || undefined }],
      };
    }
    case "review": {
      const row = rowOf(change.rowId);
      if (!row) return "That row isn't here";
      if (state.ties[row.id]) return "Pick its match first";
      return {
        what: "Review",
        before: "To review",
        after: "Looks right",
        writes: [{ slot: { k: "reviewed", rowId: row.id }, value: true }],
      };
    }
    case "pickTie": {
      const row = rowOf(change.rowId);
      const candidates = state.ties[change.rowId];
      if (!row || !candidates) return "There's nothing to pick here";
      if (change.pick !== null && !candidates.includes(change.pick)) return "That isn't one of the matches";
      const picked = change.pick === null ? undefined : rowOf(change.pick);
      const labels = effectiveLabels(state.ledger, row);
      return {
        what: "Same money",
        before: `${candidates.length} possible matches`,
        after: picked ? `Paired with ${picked.name} ${money(picked.amount)}` : "Neither: counts on its own",
        writes: [
          { slot: { k: "tie", rowId: row.id }, value: undefined },
          { slot: { k: "pair", rowId: row.id }, value: picked?.id },
          ...(picked ? [{ slot: { k: "labels", rowId: row.id } as Slot, value: retype(labels, "Transfer") }] : []),
          { slot: { k: "reviewed", rowId: row.id }, value: true },
        ],
      };
    }
    case "createCategory": {
      const problem = nameProblem(state, change.name);
      if (problem) return problem;
      if (findCategory(state, change.id)) return "That category already exists";
      if (change.parentId) {
        const parent = categoryOf(change.parentId);
        if (!parent || parent.parentId) return "Pick a top-level category to put it under";
      }
      const category: Category = {
        id: change.id,
        name: change.name.trim(),
        parentId: change.parentId,
        color: change.color,
        archived: false,
      };
      return {
        what: "New category",
        before: "none",
        after: category.name,
        writes: [{ slot: { k: "category", id: category.id }, value: category }],
      };
    }
    case "renameCategory": {
      const category = categoryOf(change.id);
      if (!category) return "That category isn't here";
      const problem = nameProblem(state, change.name, change.id);
      if (problem) return problem;
      return {
        what: "Renamed",
        before: category.name,
        after: change.name.trim(),
        writes: [{ slot: { k: "category", id: category.id }, value: { ...category, name: change.name.trim() } }],
      };
    }
    case "setParent": {
      const category = categoryOf(change.id);
      if (!category) return "That category isn't here";
      if (change.parentId) {
        const parent = categoryOf(change.parentId);
        if (!parent || parent.id === category.id || parent.parentId) return "Pick a top-level category to put it under";
        if (activeCategories(state).some((c) => c.parentId === category.id)) {
          return `${category.name} has categories under it, so it stays at the top`;
        }
      }
      return {
        what: `${category.name} sits under`,
        before: category.parentId ? categoryName(state, category.parentId) : "the top level",
        after: change.parentId ? categoryName(state, change.parentId) : "the top level",
        writes: [{ slot: { k: "category", id: category.id }, value: { ...category, parentId: change.parentId } }],
      };
    }
    case "setColor": {
      const category = categoryOf(change.id);
      if (!category) return "That category isn't here";
      return {
        what: `${category.name}'s color`,
        before: category.color,
        after: change.color,
        writes: [{ slot: { k: "category", id: category.id }, value: { ...category, color: change.color } }],
      };
    }
    case "archiveCategory": {
      const category = categoryOf(change.id);
      if (!category) return "That category isn't here";
      return {
        what: change.archived ? "Archived" : "Brought back",
        before: category.name,
        after: category.name,
        writes: [{ slot: { k: "category", id: category.id }, value: { ...category, archived: change.archived } }],
      };
    }
    case "mergeCategory": {
      const from = categoryOf(change.from);
      const into = categoryOf(change.into);
      if (!from || !into) return "That category isn't here";
      if (from.id === into.id) return "Pick a different category to merge into";
      if (into.parentId === from.id) return `${into.name} sits under ${from.name}; move it out first`;
      const writes: Plan["writes"] = [{ slot: { k: "category", id: from.id }, value: { ...from, mergedInto: into.id } }];
      // Its rows move, each with its own history.
      for (const row of state.ledger.rows) {
        const labels = effectiveLabels(state.ledger, row);
        if (labels.categoryId === from.id) {
          writes.push({ slot: { k: "labels", rowId: row.id }, value: { ...labels, categoryId: into.id } });
        }
      }
      // Rows that arrive later land in the merged-into category.
      for (const [name, id] of Object.entries(state.bankMap)) {
        if (id === from.id) writes.push({ slot: { k: "bankMap", name }, value: into.id });
      }
      // Categories under it move under what it merged into (or to the top, one level deep).
      const newParent = into.parentId ? null : into.id;
      for (const child of activeCategories(state)) {
        if (child.parentId === from.id) {
          writes.push({ slot: { k: "category", id: child.id }, value: { ...child, parentId: newParent } });
        }
      }
      return { what: "Merged", before: from.name, after: into.name, writes };
    }
    case "mapBankCategory": {
      if (!(change.name in state.bankMap)) return "Tab hasn't seen that bank category";
      if (change.categoryId && !categoryOf(change.categoryId)) return "That category isn't here";
      return {
        what: `Bank's ${change.name}`,
        before: categoryName(state, state.bankMap[change.name]),
        after: categoryName(state, change.categoryId),
        writes: [{ slot: { k: "bankMap", name: change.name }, value: change.categoryId }],
      };
    }
  }
}

function commit(state: TabState, entry: Omit<HistoryEntry, "patches">, writes: Plan["writes"]): Outcome {
  const patches: Patch[] = [];
  let next = state;
  for (const { slot, value } of writes) {
    const before = read(next, slot);
    if (deepEqual(before, value)) continue;
    patches.push({ slot, before, after: value });
    next = write(next, slot, value);
  }
  // Nothing changed: no history.
  if (patches.length === 0) return { ok: true, state, entry: null };
  const problem = invalid(next, state) ?? brokenRule(state, next);
  if (problem) return { ok: false, error: problem };
  const full: HistoryEntry = { ...entry, patches };
  return { ok: true, state: { ...next, history: [...next.history, full] }, entry: full };
}

/** The one write path. Every change goes through here and leaves a history entry. */
export function applyChange(state: TabState, change: Change, meta: Meta): Outcome {
  const p = plan(state, change);
  if (typeof p === "string") return { ok: false, error: p };
  return commit(state, { id: meta.id, at: meta.at, who: meta.who, what: p.what, before: p.before, after: p.after }, p.writes);
}

/** Whether an entry's change was undone (and not redone): an undo of it stands that wasn't itself undone. */
export function isUndone(state: TabState, entryId: string): boolean {
  return state.history.some((e) => e.undoes === entryId && !isUndone(state, e.id));
}

/** Whether an entry can still be undone: everything it touched is still as it left it. */
export function canUndo(state: TabState, entryId: string): boolean {
  const entry = state.history.find((e) => e.id === entryId);
  return Boolean(entry && entry.patches.length > 0 && entry.patches.every((p) => deepEqual(read(state, p.slot), p.after)));
}

/** Puts back exactly what an entry changed, as a new entry of its own. */
export function undo(state: TabState, entryId: string, meta: Meta): Outcome {
  const entry = state.history.find((e) => e.id === entryId);
  if (!entry || entry.patches.length === 0) return { ok: false, error: "There's nothing to undo" };
  if (!canUndo(state, entryId)) return { ok: false, error: "This changed again since; undo the newer change first" };
  return commit(
    state,
    { id: meta.id, at: meta.at, who: meta.who, what: entry.undoes ? entry.what.replace(/^Undid: /, "") : `Undid: ${entry.what}`, before: entry.after, after: entry.before, undoes: entry.id },
    [...entry.patches].reverse().map((p) => ({ slot: p.slot, value: p.before })),
  );
}

/**
 * New rows from the bank: kept as sent, put in your category for the bank's
 * words (your mapping), and left in To review. Rows already here are skipped,
 * so syncing twice changes nothing.
 */
export function receiveRows(
  state: TabState,
  incoming: (Omit<SourceRow, "bankCategoryId" | "bankCategory"> & { bankCategory: string | null })[],
  meta: Meta,
): TabState {
  const known = new Set(state.ledger.rows.map((r) => r.id));
  const fresh = incoming.filter((r) => !known.has(r.id));
  if (fresh.length === 0) return state;
  const rows: SourceRow[] = fresh.map((r) => ({
    ...r,
    bankCategoryId: r.bankCategory ? (state.bankMap[r.bankCategory] ?? null) : null,
  }));
  const bankMap = { ...state.bankMap };
  for (const r of rows) if (r.bankCategory && !(r.bankCategory in bankMap)) bankMap[r.bankCategory] = null;
  const entries: HistoryEntry[] = rows.map((r, i) => ({
    id: `${meta.id}-${i}`,
    at: meta.at,
    who: "sync",
    what: "Arrived",
    before: r.bankCategory ? `bank's ${r.bankCategory}` : "no bank category",
    after: categoryName({ ...state, bankMap }, r.bankCategoryId),
    // Not undoable: rows themselves are the bank's, never edited or removed by you.
    patches: [],
    rows: [r.id],
  }));
  return {
    ...state,
    bankMap,
    ledger: { ...state.ledger, rows: [...state.ledger.rows, ...rows] },
    history: [...state.history, ...entries],
  };
}

/** Which history entries are about a row, newest first. */
export function historyOf(state: TabState, rowId: RowId): HistoryEntry[] {
  return state.history
    .filter((e) => e.rows?.includes(rowId) || e.patches.some((p) => "rowId" in p.slot && p.slot.rowId === rowId))
    .reverse();
}
