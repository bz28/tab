/**
 * The pieces every change's plan is built from (changes.ts, added-rows.ts):
 * a state with the ledger's new labels, names in words, what came loose,
 * review marks, and what moves with a row that's replaced. Pure.
 */
import { findRow, ME, type CategoryId, type Ledger, type PersonId, type RowId, type Settlement } from "@tab/ledger";

import type { Loose, TabState } from "./state";

/** Rows never change: the ledger functions get them and hand them back as they were. */
export function withLedger(state: TabState, ledger: Ledger): TabState {
  return { ...state, ledger: { ...ledger, rows: state.ledger.rows } };
}

export const categoryName = (state: TabState, id: CategoryId | null | undefined) =>
  (id && state.categories.find((c) => c.id === id)?.name) || "No category";
export const personName = (state: TabState, id: PersonId) =>
  id === ME ? "you" : (state.ledger.people.find((p) => p.id === id)?.name ?? "someone");
export const activeCategories = (state: TabState) => state.categories.filter((c) => !c.mergedInto);
export const liveCategory = (state: TabState, id: CategoryId) => activeCategories(state).find((c) => c.id === id);

/** Why a row can't go in this category: it's gone, or archived. None for No category. */
export function categoryProblem(state: TabState, id: CategoryId | null): string | null {
  if (!id) return null;
  const category = liveCategory(state, id);
  if (!category) return "That category isn't here";
  return category.archived ? `${category.name} is archived: bring it back to use it` : null;
}

/** Flags what came loose: links on the payment they came from, cash and on-me on their purchase, refunds on themselves. */
export function flagLoose(state: TabState, settlements: Settlement[], refundRows: { rowId: RowId; of: RowId }[] = []): { state: TabState; loose: Loose[] } {
  const loose = { ...state.loose };
  const added: Loose[] = [];
  const add = (rowId: RowId, item: Loose) => {
    loose[rowId] = [...(loose[rowId] ?? []), item];
    added.push(item);
  };
  for (const s of settlements) {
    if (s.kind === "link") add(s.paymentRowId, { kind: "link", share: s.share, amount: s.amount });
    else if ("rowId" in s.share) add(s.share.rowId, { kind: s.kind, share: s.share, amount: s.amount });
  }
  for (const r of refundRows) add(r.rowId, { kind: "refund", of: r.of });
  return { state: { ...state, loose }, loose: added };
}

export function clearLoose(state: TabState, rowId: RowId): TabState {
  if (!state.loose[rowId]) return state;
  const loose = { ...state.loose };
  delete loose[rowId];
  return { ...state, loose };
}

export const markReviewed = (state: TabState, rowId: RowId): TabState => ({ ...state, reviewed: { ...state.reviewed, [rowId]: true } });

/** A row you're changing the labels of: there, and not dropped by the bank. */
export function editableRow(state: TabState, rowId: RowId) {
  const row = findRow(state.ledger, rowId);
  if (!row) return "That row isn't here";
  if (row.removed) return "The bank dropped that row, so it counts nowhere";
  return row;
}

/** What sits on a replaced row besides its labels (review mark, note, pair, rows kept apart, what came loose) moves to the row that replaced it, and rows that name it (a pair, a row kept apart from it) name the new one. */
export function moveRowSlots(state: TabState, from: RowId, to: RowId): TabState {
  const move = <T>(record: Record<RowId, T>): Record<RowId, T> => {
    if (!(from in record)) return record;
    const { [from]: value, ...rest } = record;
    return { ...rest, [to]: value as T };
  };
  const pairs = Object.fromEntries(Object.entries(move(state.pairs)).map(([hidden, counted]) => [hidden, counted === from ? to : counted]));
  const apart = Object.fromEntries(Object.entries(move(state.apart)).map(([row, others]) => [row, others.includes(from) ? others.map((id) => (id === from ? to : id)) : others]));
  return { ...state, reviewed: move(state.reviewed), notes: move(state.notes), pairs, apart, loose: move(state.loose) };
}
