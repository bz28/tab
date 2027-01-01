/**
 * Rows you add yourself (money your bank won't show: cash, or another way you
 * name), planned like every other change: Add, Edit and Delete each go
 * through the one write path, with history and Undo. Only rows you added can
 * be edited or deleted; the bank's never are (rule 1). How they count is the
 * ledger's (`countsInSpend`, docs/decisions/2026-12-31_rows_you_add.md).
 */
import { carryOver, effectiveLabels, findRow, isLocalDate, ME, splitEven, type CategoryId, type Cents, type LocalDate, type RowId, type Settlement } from "@tab/ledger";

import type { Change, PlanContext, Planned } from "./changes";
import { categoryName, categoryProblem, flagLoose, markReviewed, moveRowSlots, personName, withLedger } from "./plan-parts";
import { addedRowOf, deepEqual, writeSlot, type AddedRow, type SourceRow, type TabState } from "./state";
import { ledgerErrorWords, signedMoney } from "./words";
import { formatDay } from "@/lib/dates";

export type AddedRowChange = Extract<Change, { kind: "addRow" | "editRow" | "deleteRow" }>;

/** The most a row you add can be, either way: $1,000,000.00. */
export const MAX_ADDED_CENTS = 100_000_000;

/** What you typed for a row you add, or why it can't be saved, in words. */
export function addedRowProblem(fields: { amount: Cents; date: LocalDate; name: string; how: string }): string | null {
  if (!Number.isSafeInteger(fields.amount) || fields.amount === 0) return "Type how much it was";
  if (Math.abs(fields.amount) > MAX_ADDED_CENTS) return "Keep it under $1,000,000.00";
  if (!isLocalDate(fields.date)) return "Pick a real date";
  const name = fields.name.trim();
  if (!name) return "Say what it was";
  if (name.length > 60) return "Keep what it was under 60 characters";
  const how = fields.how.trim();
  if (!how) return fields.amount < 0 ? "Say how you paid" : "Say how you got it";
  return how.length > 40 ? "Keep how it was paid under 40 characters" : null;
}

/** "Dinner at Lupa · −$60.00 · Dec 12, 2026 · Cash", the way history shows a row you added. */
export function addedRowWords(row: AddedRow): string {
  // Kept in history as written, so always with its year.
  return `${row.name} · ${signedMoney(row.amount)} · ${formatDay(row.date, null)} · ${row.how}`;
}

/** A row you added that's here: the only kind Edit and Delete take. */
function addedRowHere(state: TabState, rowId: RowId): { row: SourceRow; value: AddedRow } | string {
  const row = state.ledger.rows.find((r) => r.id === rowId);
  if (!row) return "That row isn't here";
  const value = addedRowOf(row);
  if (!value) return "Only payments you added can be changed or deleted: the bank's stay as it sent them";
  return { row, value };
}

const slot = (rowId: RowId) => ({ k: "addedRow" as const, rowId });

/** Every settlement on a row's shares (links to them, cash, on me) or from it (what it paid back). */
const touches = (rowId: RowId) => (s: Settlement) => ("rowId" in s.share && s.share.rowId === rowId) || (s.kind === "link" && s.paymentRowId === rowId);

/** Takes a row and everything on it out of the state: its labels, what's settled on or from it, its review mark, note and flags. */
function without(state: TabState, rowId: RowId): TabState {
  const ledger = state.ledger;
  const labels = { ...ledger.labels };
  delete labels[rowId];
  const drop = <T>(record: Record<RowId, T>) => {
    if (!(rowId in record)) return record;
    const next = { ...record };
    delete next[rowId];
    return next;
  };
  const next = withLedger(state, { ...ledger, labels, settlements: ledger.settlements.filter((s) => !touches(rowId)(s)) });
  return writeSlot({ ...next, reviewed: drop(state.reviewed), notes: drop(state.notes), loose: drop(state.loose) }, slot(rowId), undefined);
}

export function planAddedRow(state: TabState, change: AddedRowChange, ctx: PlanContext): Planned | string {
  switch (change.kind) {
    case "addRow": {
      const problem = addedRowProblem(change);
      if (problem) return problem;
      const categoryId: CategoryId | null = change.categoryId ?? null;
      if (categoryId && change.amount > 0) return "Money in has no category";
      const categoryWrong = categoryProblem(state, categoryId);
      if (categoryWrong) return categoryWrong;
      const id = ctx.newId();
      const value: AddedRow = { key: id, amount: change.amount, date: change.date, name: change.name.trim(), how: change.how.trim() };
      // You just said what it is, so it's reviewed; its category, if you gave one, is its first label.
      let next = markReviewed(writeSlot(state, slot(id), value), id);
      if (categoryId) {
        const row = findRow(next.ledger, id);
        if (!row) return "That row isn't here";
        next = withLedger(next, { ...next.ledger, labels: { ...next.ledger.labels, [id]: { ...effectiveLabels(next.ledger, row), categoryId } } });
      }
      // Who it was for, from the Add form's faces: split evenly with you, in the same change, so one Undo takes both.
      const people = change.people ?? [];
      if (people.length) {
        if (change.amount > 0) return "Money in isn't split: link it to what someone owes you";
        const split = splitEven(next.ledger, id, [ME, ...people]);
        if (!split.ok) return ledgerErrorWords(split.error);
        next = withLedger(next, split.value.ledger);
      }
      const splitWith = people.length ? ` · split with ${people.map((p) => personName(state, p)).join(", ")}` : "";
      const after = `${addedRowWords(value)}${categoryId ? ` · ${categoryName(state, categoryId)}` : ""}${splitWith}`;
      return { next, what: "Added by you", before: "none", after, entityId: id, rowId: id, loose: [] };
    }
    case "editRow": {
      const here = addedRowHere(state, change.rowId);
      if (typeof here === "string") return here;
      const problem = addedRowProblem(change);
      if (problem) return problem;
      const old = here.value;
      const value: AddedRow = { key: old.key, amount: change.amount, date: change.date, name: change.name.trim(), how: change.how.trim() };
      if (deepEqual(value, old)) return "There's nothing to save";
      // The next version is a row of its own; everything on the old one moves to it, fitted to its amount (as a bank's new version, E7).
      const id = ctx.newId();
      const both = writeSlot(state, slot(id), value);
      let moved: TabState;
      let loose: Planned["loose"] = [];
      if (old.amount * value.amount > 0) {
        const carried = carryOver(both.ledger, here.row.id, id);
        if (!carried.ok) return "That couldn't be saved. Try again";
        const flagged = flagLoose(withLedger(both, carried.value.ledger), carried.value.loose);
        moved = flagged.state;
        loose = flagged.loose;
      } else {
        // Money out became money in (or back): only a row that's just yours, with nothing linked, can switch; it starts over as is.
        const labels = effectiveLabels(state.ledger, here.row);
        const split = labels.shares.some((s) => s.person !== ME);
        if (split || state.ledger.settlements.some(touches(here.row.id))) {
          return "It's split or linked: make it just you and take off its paybacks first, then switch money out and money in";
        }
        const unlabeled = { ...both.ledger.labels };
        delete unlabeled[here.row.id];
        moved = withLedger(both, { ...both.ledger, labels: unlabeled });
      }
      const next = writeSlot(moveRowSlots(moved, here.row.id, id), slot(here.row.id), undefined);
      return { next, what: "Edited", before: addedRowWords(old), after: addedRowWords(value), entityId: id, rowId: id, loose };
    }
    case "deleteRow": {
      const here = addedRowHere(state, change.rowId);
      if (typeof here === "string") return here;
      // Paybacks linked to its shares come loose on the money they came from, so you see what to relink.
      const flagged = flagLoose(state, state.ledger.settlements.filter((s) => s.kind === "link" && "rowId" in s.share && s.share.rowId === here.row.id));
      return { next: without(flagged.state, here.row.id), what: "Deleted", before: addedRowWords(here.value), after: "none", entityId: here.row.id, rowId: here.row.id, loose: flagged.loose };
    }
  }
}
