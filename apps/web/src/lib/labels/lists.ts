/**
 * The long lists money in picks from: every purchase a payback could have paid
 * for ("What did Sean pay you back for?") and every charge a refund could be
 * of ("Refund of which charge?"). They run over your whole history, so the
 * server works them out (`purchasesFor`, `chargeLines`) and a screen never
 * needs every row to show them.
 *
 * Each list has one definition, a row at a time (`purchaseLine`,
 * `chargeLine`): the server runs it over every row, and To review's drafts
 * are laid on top in the browser by running the same line on the few rows
 * the drafts touch (`withDrafted`), read from the screen's slice with the
 * drafts planned in (`plannedState`). The rest of the list is as saved,
 * since a draft changes nothing else. Pure: no clock, no I/O.
 */
import { effectiveLabels, findRow, indexLedger, ME, NEW_YORK, openOn, purchaseDate, type Cents, type LedgerIndex, type LocalDate, type PersonId, type RowId, type ShareRef } from "@tab/ledger";

import { newestFirst, purchaseWords, rowLine, type RowLine } from "./sheets";
import { accountWords, type SourceRow, type TabState } from "./state";

/** A purchase money in could have paid for: what it was, and how much of it can still be paid back. */
export interface Purchase {
  id: RowId;
  name: string;
  date: LocalDate;
  account: string;
  /** What it cost, positive cents. */
  amount: Cents;
  /** Your own part of it, positive cents: what a payback can still take a share of. */
  yours: Cents;
  /** What each person still owes on it, by person (only those who owe something). */
  owedBy: Record<PersonId, Cents>;
  /** It has a refund: a payback can pay what someone already owes on it, but a share is grown only on its own screen. */
  refunded: boolean;
  /** People whose open share on it is still only drafted in To review (a split not confirmed yet): "Drafted in To review". */
  drafted: PersonId[];
  logoUrl?: string;
}

/** The list's one order: newest day first, then the newest id first (so it never ties). */
const purchaseOrder = (a: Purchase, b: Purchase) => (a.date === b.date ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.date < b.date ? 1 : -1);

/**
 * One row as "What did Sean pay you back for?" lists it, or null when it isn't one: money out that's spending, not a
 * refund, not dropped by the bank, not the hidden side of a pair, with something of it that can still be paid back
 * (your part, or what someone owes on it). Named as every screen names a purchase (`purchaseWords`). Given `saved`
 * (when `state` has To review's drafts planned on top), `drafted` says whose share is still only a draft.
 */
export function purchaseLine(state: TabState, row: SourceRow, at: LedgerIndex, saved: TabState = state): Purchase | null {
  const ledger = state.ledger;
  // The hidden side of a pair is the same money as a row that's already listed (a Venmo and the bank row that paid it).
  if (row.removed || row.amount >= 0 || row.id in state.pairs) return null;
  const labels = effectiveLabels(ledger, row);
  if (labels.type !== "Spending" || labels.refundOf !== undefined) return null;
  const yours = Math.max(0, -(labels.shares.find((s) => s.person === ME)?.amount ?? 0));
  const owedBy: Record<PersonId, Cents> = {};
  for (const s of labels.shares) {
    if (s.person === ME) continue;
    const open = openOn(ledger, { rowId: row.id, person: s.person }, at);
    if (open > 0) owedBy[s.person] = open;
  }
  if (yours <= 0 && Object.keys(owedBy).length === 0) return null;
  // `state` with To review's drafts on top (`plannedState`): a share that isn't saved at all is only drafted.
  const drafted = saved === state ? [] : Object.keys(owedBy).filter((person) => onlyDrafted(saved, { rowId: row.id, person }));
  return {
    id: row.id,
    name: purchaseWords(state, row),
    date: purchaseDate(row, NEW_YORK),
    account: accountWords(state.accounts.find((a) => a.id === row.accountId), row),
    amount: -row.amount,
    yours,
    owedBy,
    refunded: at.refundsOf(row.id).length > 0,
    drafted,
    ...(row.logoUrl ? { logoUrl: row.logoUrl } : {}),
  };
}

/**
 * "What did Sean pay you back for?": every purchase (`purchaseLine`), all history, newest first. No ranking or
 * guessing: the list is the same whoever sent the money; `owedBy` says what each person owes on each, so the screen
 * reads it for whoever sent it.
 */
export function purchasesFor(state: TabState, saved: TabState = state): Purchase[] {
  const at = indexLedger(state.ledger);
  return state.ledger.rows.flatMap((row) => purchaseLine(state, row, at, saved) ?? []).sort(purchaseOrder);
}

/**
 * Whether a share exists only in To review's drafts: what's saved has no share for that person on that row (the
 * split that makes it isn't confirmed). A saved share that a draft would change is still a real, saved share.
 */
export function onlyDrafted(saved: TabState, share: ShareRef): boolean {
  if (!("rowId" in share)) return false;
  const row = findRow(saved.ledger, share.rowId);
  return !row || !effectiveLabels(saved.ledger, row).shares.some((s) => s.person === share.person);
}

/**
 * A list as saved with To review's drafts laid on top: each row the drafts touch (`touched`, every one in the
 * screen's slice) listed as `line` reads it now (gone, changed or new), every other row as saved, in the list's order.
 */
export function withDrafted<T extends { id: RowId }>(list: readonly T[], touched: ReadonlySet<RowId>, line: (rowId: RowId) => T | null, order: (a: T, b: T) => number): T[] {
  if (touched.size === 0) return [...list];
  const lines = [...touched].flatMap((id) => line(id) ?? []);
  return [...list.filter((p) => !touched.has(p.id)), ...lines].sort(order);
}

/**
 * Every purchase with To review's drafts on top (`planned`, the slice with them planned in), for To review's money-in
 * card: a share a drafted split makes is there, marked drafted, and one another drafted payback takes is gone.
 */
export function plannedPurchases(list: readonly Purchase[], saved: TabState, planned: TabState, touched: ReadonlySet<RowId>): Purchase[] {
  const at = indexLedger(planned.ledger);
  return withDrafted(list, touched, (id) => {
    const row = findRow(planned.ledger, id) as SourceRow | undefined;
    return row ? purchaseLine(planned, row, at, saved) : null;
  }, purchaseOrder);
}

/**
 * Every purchase as saved, for a payback list outside To review (the Link sheet): what each person owes is what's
 * saved, never a draft's; a share only drafted there (`planned`) is added, marked, so it shows but isn't linked.
 */
export function purchasesWithDrafts(list: readonly Purchase[], saved: TabState, planned: TabState, touched: ReadonlySet<RowId>): Purchase[] {
  const drafts = new Map(plannedPurchases(list, saved, planned, touched).map((p) => [p.id, p]));
  return list.map((p) => {
    const d = drafts.get(p.id);
    if (!d || d.drafted.length === 0) return p;
    return { ...p, owedBy: { ...p.owedBy, ...Object.fromEntries(d.drafted.map((person) => [person, d.owedBy[person] ?? 0])) }, drafted: d.drafted };
  });
}

// ---------------------------------------------------------------- refunds

/** A charge a refund could be of: the row, and the room left on it for a refund (its amount, less its refunds). */
export interface Charge extends RowLine {
  /** Positive cents: what's not refunded yet, counting every refund of it. */
  room: Cents;
}

/** One row as a charge a refund can be of, or null: a purchase (Spending) from your bank, not dropped by it. A row you added is never refunded (the ledger's check holds it). */
export function chargeLine(state: TabState, row: SourceRow, at: LedgerIndex): Charge | null {
  if (row.removed || row.added || row.amount >= 0 || effectiveLabels(state.ledger, row).type !== "Spending") return null;
  return { ...rowLine(state, row), room: -row.amount - at.refundsOf(row.id).reduce((total, x) => total + x.amount, 0) };
}

/** Every charge (`chargeLine`), newest first: the list "Refund of which charge?" picks from, for any refund. */
export function chargeLines(state: TabState): Charge[] {
  const at = indexLedger(state.ledger);
  return state.ledger.rows.flatMap((row) => chargeLine(state, row, at) ?? []).sort(newestFirst);
}

/** Every charge with To review's drafts planned in (`planned`, the slice): a drafted refund takes room on its charge. */
export function plannedCharges(list: readonly Charge[], planned: TabState, touched: ReadonlySet<RowId>): Charge[] {
  const at = indexLedger(planned.ledger);
  return withDrafted(list, touched, (id) => {
    const row = findRow(planned.ledger, id) as SourceRow | undefined;
    return row ? chargeLine(planned, row, at) : null;
  }, newestFirst);
}

/**
 * "Refund of which charge?": money in, and every charge it could refund, as a plain list, newest first: a charge
 * from on or before the refund's day with room for it (its amount, less its other refunds). The write path checks
 * the same when you pick (`applyRefund`).
 */
export interface RefundChoices {
  refund: RowLine;
  /** The charge it refunds now, if it's a refund already. */
  current: RowId | null;
  charges: RowLine[];
}

/** The refund's choices from the list of every charge (`chargeLines`, or `plannedCharges`) and the state it's on. */
export function refundChoicesFrom(state: TabState, rowId: RowId, charges: readonly Charge[]): RefundChoices | null {
  const row = findRow(state.ledger, rowId) as SourceRow | undefined;
  if (!row || row.removed || row.amount <= 0) return null;
  const refund = rowLine(state, row);
  const labels = effectiveLabels(state.ledger, row);
  const current = labels.refundOf ?? null;
  // This refund's own amount is room on the charge it refunds now: it would move, not add.
  const mine = labels.type === "Refund" ? current : null;
  return {
    refund,
    current,
    charges: charges
      .filter((c) => c.date <= refund.date && c.room + (c.id === mine ? row.amount : 0) >= row.amount)
      .map(({ room: _, ...line }) => line),
  };
}

/** "Refund of which charge?" on a whole state: the Refund sheet's (the server's). */
export function refundChoices(state: TabState, rowId: RowId): RefundChoices | null {
  return refundChoicesFrom(state, rowId, chargeLines(state));
}
