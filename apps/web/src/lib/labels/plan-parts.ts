/**
 * The pieces every change's plan is built from (changes.ts, added-rows.ts):
 * a state with the ledger's new labels, names in words, what came loose,
 * review marks, and what moves with a row that's replaced. Pure.
 */
import { findRow, ME, refPerson, trimSettlements, withoutStaleMarks, type CategoryId, type Cents, type Ledger, type PersonId, type RowId, type Settlement, type ShareRef } from "@tab/ledger";

import { formatCents } from "@/lib/money";

import { deepEqual, withLanded, type Category, type Loose, type TabState } from "./state";
import { money, owedBeforeTab } from "./words";

/** Rows never change: the ledger functions get them and hand them back as they were. */
export function withLedger(state: TabState, ledger: Ledger): TabState {
  return { ...state, ledger: { ...ledger, rows: state.ledger.rows } };
}

export const categoryName = (state: TabState, id: CategoryId | null | undefined) =>
  (id && state.categories.find((c) => c.id === id)?.name) || "No category";
export const personName = (state: TabState, id: PersonId) =>
  id === ME ? "you" : (state.ledger.people.find((p) => p.id === id)?.name ?? "someone");
/** A share in words, with its amount when given: "Jordan Lee's $43.20 on Whole Foods", "Morgan's starting balance". */
export function refWords(state: TabState, ref: ShareRef, amount?: Cents): string {
  if ("startingBalanceId" in ref) {
    const b = state.ledger.startingBalances.find((x) => x.id === ref.startingBalanceId);
    // "what Sam Park owed before Tab", or with an amount "$20.00 of what Sam Park owed before Tab".
    const owed = owedBeforeTab(b ? personName(state, b.person) : "someone");
    return amount === undefined ? owed : `${formatCents(amount)} of ${owed}`;
  }
  const row = findRow(state.ledger, ref.rowId);
  const whose = `${personName(state, ref.person)}'s`;
  return amount === undefined ? `${whose} share of ${row?.name ?? "a row"}` : `${whose} ${formatCents(amount)} on ${row?.name ?? "a row"}`;
}

export const activeCategories = (state: TabState) => state.categories.filter((c) => !c.mergedInto);
export const liveCategory = (state: TabState, id: CategoryId) => activeCategories(state).find((c) => c.id === id);

/**
 * Where the bank's words that land in a category go when you archive it, unless you pick somewhere: the category it
 * sits under (Bars → Food & drink), while that's live and not archived; else No category. The one default the
 * Archive section shows and the write path uses when none is given.
 */
export function archiveLandsIn(state: TabState, category: Pick<Category, "parentId">): CategoryId | null {
  const parent = category.parentId ? liveCategory(state, category.parentId) : undefined;
  return parent && !parent.archived ? parent.id : null;
}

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

/** What sits on a replaced row besides its labels (review mark, note, pair, rows kept apart, the category it landed in, what came loose) moves to the row that replaced it, and rows that name it (a pair, a row kept apart from it) name the new one. */
export function moveRowSlots(state: TabState, from: RowId, to: RowId): TabState {
  const move = <T>(record: Record<RowId, T>): Record<RowId, T> => {
    if (!(from in record)) return record;
    const { [from]: value, ...rest } = record;
    return { ...rest, [to]: value as T };
  };
  const pairs = Object.fromEntries(Object.entries(move(state.pairs)).map(([hidden, counted]) => [hidden, counted === from ? to : counted]));
  const apart = Object.fromEntries(Object.entries(move(state.apart)).map(([row, others]) => [row, others.includes(from) ? others.map((id) => (id === from ? to : id)) : others]));
  return withLanded({ ...state, reviewed: move(state.reviewed), notes: move(state.notes), pairs, apart, pairKept: move(state.pairKept), pairedOver: move(state.pairedOver), loose: move(state.loose) }, move(state.landed));
}

/**
 * The one step that lets go of what no longer fits after shares changed, whatever changed them (a split, just me, a
 * new type, a refund, an Undo putting a split back): every settlement on a row whose labels differ from `before`'s that
 * its share no longer holds (the share is gone, or smaller than what's settled on it) comes loose, newest first, and is
 * flagged where you'll see it (`flagLoose`); a share's mark of the payback that made it holds only while that link does.
 * Nothing is dropped silently, and nothing is left on a share that isn't there (`check()`'s settlement-on-gone-share
 * refuses whatever would be).
 */
export function letGo(before: TabState, next: TabState): { state: TabState; loose: Loose[] } {
  const rows = new Set([...Object.keys(before.ledger.labels), ...Object.keys(next.ledger.labels)]);
  // Rows still here: a version that's gone (an Undo past an edit of a payment you added) is refused by the write path's
  // own check until the newer change is undone, never quietly emptied.
  const here = new Set(next.ledger.rows.map((r) => r.id));
  const changed = [...rows].filter((id) => here.has(id) && !deepEqual(before.ledger.labels[id], next.ledger.labels[id]));
  const trimmed = changed.length ? trimSettlements(next.ledger, changed) : { ledger: next.ledger, loose: [] };
  // A share's mark of the payback that made it holds only while that link does (`withoutStaleMarks`).
  const ledger = withoutStaleMarks(trimmed.ledger);
  if (trimmed.loose.length === 0) return { state: ledger === next.ledger ? next : withLedger(next, ledger), loose: [] };
  return flagLoose(withLedger(next, ledger), trimmed.loose);
}

/**
 * What came loose, in words for a change's history, naming whose and how much: ", Sam Park's $22.50 link came loose".
 * The history of every row it touches shows the entry (the payment's too), with the row it's about named there.
 */
export function looseSaid(state: TabState, loose: readonly Loose[], verb = "came loose"): string {
  const words = loose.map((item) => {
    if (item.kind === "refund") return `a refund of ${findRow(state.ledger, item.of)?.name ?? "it"} ${verb}`;
    const who = personName(state, refPerson(state.ledger, item.share) ?? "");
    const whose = who === "you" ? "your" : `${who}'s`;
    return item.kind === "link" ? `${whose} ${money(item.amount)} link ${verb}` : `${whose} ${money(item.amount)} ${item.kind === "cash" ? "paid in cash" : "on me"} ${verb}`;
  });
  return words.length ? `, ${words.join(", ")}` : "";
}

/**
 * A purchase in a few words, the one way every screen names what a share is part of: the merchant
 * ("Los Tacos No. 1"), or for money you sent a person on Venmo (a row that names one: `party`), "your $30.00 Venmo to Jordan Lee", so
 * Alex's share of it never reads as if it were Jordan's.
 */
export function purchaseWords(state: Pick<TabState, "accounts">, row: { name: string; amount: Cents; accountId: string | null; party?: string }): string {
  const venmo = state.accounts.find((a) => a.id === row.accountId)?.kind === "venmo";
  return venmo && row.amount < 0 && row.party ? `your ${formatCents(-row.amount)} Venmo to ${row.party}` : row.name;
}

/**
 * A payback through a row the bank dropped, in words, naming what was dropped: the one wording its flag and its
 * history ("It's handled") both use. "The bank dropped Made-up Bistro: relink Sam Park's $30.00".
 */
export function droppedWords(state: TabState, s: Exclude<Settlement, { kind: "onMe" }>): string {
  const ledger = state.ledger;
  const share = s.share;
  const person = "rowId" in share ? share.person : ledger.startingBalances.find((b) => b.id === share.startingBalanceId)?.person;
  const who = personName(state, person ?? "");
  const shareRow = "rowId" in s.share ? findRow(ledger, s.share.rowId) : undefined;
  const what = shareRow ? purchaseWords(state, shareRow) : owedBeforeTab(who);
  if (s.kind === "cash") return `The bank dropped ${what}, so ${who}'s ${formatCents(s.amount)} paid in cash isn't on anything now`;
  if (shareRow?.removed) return `The bank dropped ${what}: relink ${who}'s ${formatCents(s.amount)}`;
  const payment = findRow(ledger, s.paymentRowId);
  // A debt from before Tab says whose in its own words ("$40.00 of what Morgan Reyes owed before Tab"), never twice.
  const paid = shareRow ? `${who}'s ${formatCents(s.amount)} on ${what}` : refWords(state, s.share, s.amount);
  return `The bank dropped ${payment?.name ?? "the payment"}, so ${paid} isn't paid back now`;
}
