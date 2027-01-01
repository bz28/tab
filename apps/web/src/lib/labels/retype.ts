/**
 * A row's type, and the links that come off when money in stops being a payback: which types a row can have, the
 * pair a type would break, a row retyped (what no longer fits comes loose), and `linksOff`, the one step setType and
 * refund share for a payment's own links ("They weren't in these" included). Pure; planned by changes.ts.
 */
import {
  ADDED_ROW_TYPES,
  effectiveLabels,
  findRow,
  madeShare,
  ME,
  retype,
  takeBack,
  trimSettlements,
  type Cents,
  type Ledger,
  type PersonId,
  type Row,
  type RowId,
  type RowType,
  type Settlement,
} from "@tab/ledger";

import { flagLoose, markReviewed, personName, withLedger } from "./plan-parts";
import type { Loose, TabState } from "./state";
import { ledgerErrorWords } from "./words";

/**
 * The pair a new type would break, if any: a pair holds while its hidden row is a Transfer, and its counted row
 * too when the money moved between your accounts (opposite ways; apply.ts checks the same). The counted side
 * of the same payment seen twice (a Venmo and the bank row that funded it) can be any type. The one rule the
 * row screen asks before and the write path refuses by.
 */
export function pairBreaks(state: TabState, rowId: RowId, type: RowType): { hidden: RowId; other: RowId } | null {
  const pair = pairOf(state, rowId);
  if (!pair || type === "Transfer") return null;
  if (pair.hidden === rowId) return pair;
  const row = findRow(state.ledger, rowId);
  const other = findRow(state.ledger, pair.other);
  return row && other && row.amount * other.amount < 0 ? pair : null;
}

/** The pair a row is in, either side: the hidden row's id (what Unpair takes) and the other row. */
export function pairOf(state: TabState, rowId: RowId): { hidden: RowId; other: RowId } | null {
  const counted = state.pairs[rowId];
  if (counted) return { hidden: rowId, other: counted };
  const hidden = Object.keys(state.pairs).find((h) => state.pairs[h] === rowId);
  return hidden ? { hidden, other: hidden } : null;
}

/**
 * The types a row can have, by which way the money went: the one list the row
 * screen offers and the write path allows. Spending is money out; Income,
 * Payback and Refund are money in (a Refund is picked with its charge); a
 * Transfer either way.
 */
export function typesFor(row: { amount: Cents; added?: Row["added"] }): RowType[] {
  const types: RowType[] = row.amount < 0 ? ["Spending", "Transfer"] : ["Income", "Payback", "Refund", "Transfer"];
  // A row you added is a purchase or money in, never a transfer or a refund (the ledger's ADDED_ROW_TYPES, which check() holds).
  return row.added ? types.filter((t) => ADDED_ROW_TYPES.includes(t)) : types;
}

export const typeFits = (type: RowType, row: { amount: Cents; added?: Row["added"] }) => typesFor(row).includes(type);

/**
 * A row gets a new type. What no longer fits comes loose and is flagged:
 * links from money in that's no longer a Payback, settlements on a purchase
 * that's no longer Spending, and refunds of it. A refund that stops being one
 * goes back to just you. (A payment's links you were told about are taken off first, by `linksOff`.)
 */
export function retypeRow(state: TabState, rowId: RowId, type: RowType): { state: TabState; loose: Loose[] } {
  const ledger = state.ledger;
  const row = findRow(ledger, rowId);
  if (!row) return { state, loose: [] };
  const labels = effectiveLabels(ledger, row);
  let nextLabels = retype(labels, type);
  if (labels.refundOf !== undefined && type !== "Refund") {
    nextLabels = { ...nextLabels, mode: "even", shares: [{ person: ME, amount: row.amount }] };
  }
  let next: Ledger = { ...ledger, labels: { ...ledger.labels, [rowId]: nextLabels } };
  const looseSettlements: Settlement[] = [];
  const looseRefunds: { rowId: RowId; of: RowId }[] = [];
  if (type !== "Payback") {
    const isLink = (s: Settlement) => s.kind === "link" && s.paymentRowId === rowId;
    looseSettlements.push(...next.settlements.filter(isLink));
    next = { ...next, settlements: next.settlements.filter((s) => !isLink(s)) };
  }
  if (labels.type === "Spending" && type !== "Spending") {
    const refunds = next.rows.filter((r) => next.labels[r.id]?.type === "Refund" && next.labels[r.id]?.refundOf === rowId);
    const cleared = { ...next.labels };
    for (const r of refunds) {
      delete cleared[r.id];
      looseRefunds.push({ rowId: r.id, of: rowId });
    }
    next = { ...next, labels: cleared };
  }
  const trimmed = trimSettlements(next, [rowId]);
  looseSettlements.push(...trimmed.loose);
  return flagLoose(withLedger(state, trimmed.ledger), looseSettlements, looseRefunds);
}

/**
 * Money in you say is income, with no category of its own yet, goes where your bank's income goes: the category your
 * INCOME words are filed under (Income, unless you moved them), never "No category" because the bank called it
 * "Transfer in". One rule for every way you make a row Income (its type, "Not a payback"; a pair undone goes back to
 * how the bank had it, untouched), named in that change's history. A category it already has,
 * or none to file it under (the bank's income words go nowhere, or that category is archived or merged), stays as is.
 */
export function fileAsIncome(state: TabState, rowId: RowId): { state: TabState; words: string } {
  const row = findRow(state.ledger, rowId);
  const labels = row ? effectiveLabels(state.ledger, row) : undefined;
  const into = state.bankMap["INCOME"] ?? null;
  const category = state.categories.find((c) => c.id === into && !c.archived && !c.mergedInto);
  if (!row || !labels || labels.type !== "Income" || labels.categoryId !== null || !category) return { state, words: "" };
  // Said in the change's history, as every other thing a change does is: "Income, filed under Income".
  return { state: withLedger(state, { ...state.ledger, labels: { ...state.ledger.labels, [rowId]: { ...labels, categoryId: category.id } } }), words: `, filed under ${category.name}` };
}

/**
 * "They weren't in this": a link comes off with the share it made (`takeBack`), and whatever else had settled that
 * share comes loose and is flagged. The purchase changed, so it's reviewed. "Sam Park taken off Pietro's Pizzeria".
 */
export function takeBackShare(state: TabState, paymentRowId: RowId, share: { rowId: RowId; person: PersonId }): { state: TabState; words: string; loose: Loose[] } | string {
  const result = takeBack(state.ledger, paymentRowId, share);
  if (!result.ok) return ledgerErrorWords(result.error);
  const flagged = flagLoose(withLedger(state, result.value.ledger), result.value.loose);
  const row = findRow(state.ledger, share.rowId);
  return { state: markReviewed(flagged.state, share.rowId), words: `${personName(state, share.person)} taken off ${row?.name ?? "the purchase"}`, loose: flagged.loose };
}

/** The links from a payment that made the share they pay (`madeShare`): what "They weren't in this" would take off with them. */
function madeShares(state: { ledger: Ledger }, paymentRowId: RowId): { rowId: RowId; person: PersonId; amount: Cents }[] {
  return state.ledger.settlements.flatMap((s) =>
    s.kind === "link" && s.paymentRowId === paymentRowId && "rowId" in s.share && madeShare(state.ledger, paymentRowId, s.share)
      ? [{ rowId: s.share.rowId, person: s.share.person, amount: s.amount }]
      : [],
  );
}

/**
 * Money in that stops being a payback (a new type, a refund) loses its links, one way for both: with `takeShares`
 * ("They weren't in these"), each link whose payback made its share takes that share off too (`takeBack`); the rest
 * come loose, flagged on the payment (and on the person's page) to link again, and named in the history.
 */
export function linksOff(state: TabState, paymentRowId: RowId, takeShares: boolean): { state: TabState; loose: Loose[]; words: string } | string {
  let next = state;
  const loose: Loose[] = [];
  let words = "";
  if (takeShares) {
    for (const made of madeShares(next, paymentRowId)) {
      const out = takeBackShare(next, paymentRowId, made);
      if (typeof out === "string") return out;
      next = out.state;
      loose.push(...out.loose);
      words += `, ${out.words}`;
    }
  }
  const isOwn = (s: Settlement) => s.kind === "link" && s.paymentRowId === paymentRowId;
  const own = next.ledger.settlements.filter(isOwn);
  if (own.length === 0) return { state: next, loose, words };
  const flagged = flagLoose(withLedger(next, { ...next.ledger, settlements: next.ledger.settlements.filter((s) => !isOwn(s)) }), own);
  return { state: flagged.state, loose: [...loose, ...flagged.loose], words };
}
