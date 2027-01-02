import { proportionalParts, sum } from "./money";
import { pinnedTypes, ruleFor, withRule } from "./rules";
import { ME, type Cents, type Labels, type Ledger, type PayeeRule, type PersonId, type Row, type RowId, type RowType, type Settlement, type Share, type ShareRef } from "./types";

/**
 * Shared lookups. A share is identified by its row and person (one share per
 * person per row), or by a starting balance's id.
 */

export function findRow(ledger: Ledger, rowId: RowId): Row | undefined {
  return ledger.rows.find((r) => r.id === rowId);
}

/**
 * What the bank's words say is your own money moving between your accounts,
 * never spending or a payback: a credit card payment (on either side), and
 * money to or from a savings or investment account. Zelle, Venmo and other
 * transfers to people are not here: they stay Spending or Payback until you
 * say otherwise (docs/decisions/2026-12-29_default_types.md).
 */
export const OWN_MONEY_MOVES: readonly string[] = [
  "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
  "TRANSFER_IN_SAVINGS",
  "TRANSFER_OUT_SAVINGS",
  "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS",
  "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS",
];

/** Whether the bank's words are `group` or one of its finer kinds (INCOME_WAGES is INCOME). */
const saysBank = (words: string | null, group: string) => words !== null && (words === group || words.startsWith(`${group}_`));

/**
 * What the bank's words make untouched money in, on any date, first match
 * wins (finer words first): the table in
 * docs/decisions/2026-12-30_before_your_start_date.md. "person" is money that
 * could be someone paying you back (`mayBeAPerson`); every other line is a
 * kind of money that never is one, so it keeps its type whatever the date.
 */
export const MONEY_IN: readonly { words: string; in: RowType | "person" }[] = [
  // Your own money moving: a card payment arriving, from savings or investments (OWN_MONEY_MOVES).
  ...OWN_MONEY_MOVES.map((words) => ({ words, in: "Transfer" as const })),
  // A Zelle or Venmo from a friend looks like this.
  { words: "TRANSFER_IN", in: "person" },
  // A credit on a loan's own account is a loan payment arriving: your own money.
  { words: "LOAN_PAYMENTS", in: "Transfer" },
  // A cash advance or a loan paid out to you is borrowed money: not income, not a refund.
  { words: "LOAN_DISBURSEMENTS", in: "Transfer" },
  // A paycheck. (From Zelle or Venmo by name, it could be a friend: `mayBeAPerson`.)
  { words: "INCOME", in: "Income" },
  // Winnings are income. Before ENTERTAINMENT, which would make them a refund.
  { words: "ENTERTAINMENT_CASINOS_AND_GAMBLING", in: "Income" },
  // A merchant's category: money back is a Refund, lowering that category.
  ...[
    "BANK_FEES",
    "ENTERTAINMENT",
    "FOOD_AND_DRINK",
    "GENERAL_MERCHANDISE",
    "GENERAL_SERVICES",
    "GOVERNMENT_AND_NON_PROFIT",
    "HOME_IMPROVEMENT",
    "MEDICAL",
    "PERSONAL_CARE",
    "RENT_AND_UTILITIES",
    "TRANSPORTATION",
    "TRAVEL",
  ].map((words) => ({ words, in: "Refund" as const })),
];

/** The `MONEY_IN` line a row's words match: its finer words first, then its main ones. */
function moneyInLine(row: Row) {
  for (const words of [row.bankDetail ?? null, row.bankCategory ?? null]) {
    const line = MONEY_IN.find((l) => saysBank(words, l.words));
    if (line) return line;
  }
  return undefined;
}

const ownMoneyMove = (row: Row) => row.bankDetail !== undefined && OWN_MONEY_MOVES.includes(row.bankDetail);

/**
 * Money in that could be someone paying you back: anything into Venmo (Plaid
 * calls some friends' Venmos INCOME), a TRANSFER_IN (a Zelle), INCOME on a
 * bank account that's from Zelle or Venmo by name, and money in whose words
 * Tab doesn't know or the bank didn't give (Tab doesn't guess). Never your own
 * money moving.
 */
export function mayBeAPerson(row: Row): boolean {
  if (row.amount <= 0 || ownMoneyMove(row)) return false;
  if (row.accountKind === "venmo") return true;
  const line = moneyInLine(row);
  if (line?.words === "INCOME") return /\b(zelle|venmo)\b/i.test(row.name);
  return line === undefined || line.in === "person";
}

/**
 * The type a row you never touched has, one rule for every row:
 * - Money out is Spending, or a Transfer when the bank says it's your own
 *   money moving (a card payment, savings). A Zelle or Venmo to a friend is
 *   Spending, on any date.
 * - Money in that could be someone paying you back (`mayBeAPerson`) is, from
 *   your start date on, a Payback waiting to be linked (it asks, in To
 *   review); before it, quiet: Income where the bank says INCOME, else a
 *   Transfer, counted nowhere.
 * - Any other money in is what its bank words say (`MONEY_IN`), on any date.
 */
export function asIsType(row: Row): RowType {
  if (row.amount < 0) return ownMoneyMove(row) ? "Transfer" : "Spending";
  if (mayBeAPerson(row)) {
    if (row.beforeTab !== true) return "Payback";
    return moneyInLine(row)?.words === "INCOME" ? "Income" : "Transfer";
  }
  // Not a person, so its words matched a line that isn't one.
  const line = moneyInLine(row);
  return line && line.in !== "person" ? line.in : "Payback";
}

/**
 * Money in that can pay shares back: a Payback or Income, not dropped by the
 * bank. And money in from before your start date that could be someone
 * paying you back (`mayBeAPerson`) while it still has its quiet as-is type
 * (a Transfer), whatever else sits on it (a category, a pair's own label):
 * you can still link it by hand, which makes it a Payback. (Pairing is the
 * caller's: a row paired as the same money never pays anything back.)
 */
export function canPayBack(ledger: Ledger, row: Row): boolean {
  if (row.amount <= 0 || row.removed) return false;
  const type = effectiveLabels(ledger, row).type;
  if (type === "Payback" || type === "Income") return true;
  return row.beforeTab === true && mayBeAPerson(row) && type === asIsType(row);
}

/**
 * Whether you changed this row yourself: it carries labels of its own (a type, a category, shares), set by you or on
 * your word (a split, a pair you made, a payment you picked). False for a row as the bank labeled it, including one a
 * remap, an archive or a merge kept in the category it landed in: those write no labels, so its type is still the
 * one the bank's words give it (`asIsType`). The one definition: every "did you change this?" asks it.
 */
export function changedByYou(ledger: Pick<Ledger, "labels">, row: Pick<Row, "id">): boolean {
  return ledger.labels[row.id] !== undefined;
}

/**
 * A row's "as is" labels, as though you never touched it and no rule answered it: 100% yours, in the bank's
 * category, with its as-is type (`asIsType`).
 */
export function asIsLabels(row: Row): Labels {
  return { type: asIsType(row), categoryId: row.bankCategoryId, mode: "even", shares: [{ person: ME, amount: row.amount }] };
}

/**
 * The payee rule that answers a row, and the labels it gives it: only on a row you haven't changed yourself
 * (`changedByYou`), wherever the rule applies (`withRule`): its type where it fits and no other money holds the row,
 * or its category, even where that's what the row had already (it answered the row all the same). Its type never reaches a row other money
 * holds (`pinnedTypes`: a payment linked to shares, a refunded charge); its category always does.
 * Null: no rule answers it.
 */
export function byRule(ledger: Ledger, row: Row): { rule: PayeeRule; labels: Labels } | null {
  if (!ledger.rules || ledger.rules.length === 0 || changedByYou(ledger, row)) return null;
  const rule = ruleFor(ledger.rules, row);
  if (!rule) return null;
  const labels = withRule(rule, row, asIsLabels(row), pinnedTypes(ledger).has(row.id));
  return labels ? { rule, labels } : null;
}

/**
 * A row's labels, in order: yours (`changedByYou`), else a payee rule's (`byRule`), else its "as is" labels (the
 * bank's category, its as-is type: `asIsLabels`). From your start date on, untouched money out is your Spending,
 * and money in is unsorted: a Payback with nothing linked, so all of it shows as "$X left" and it never counts as
 * income until you label it Income. Before it, the bank's type.
 */
export function effectiveLabels(ledger: Ledger, row: Row): Labels {
  return ledger.labels[row.id] ?? byRule(ledger, row)?.labels ?? asIsLabels(row);
}

/**
 * `labels` with a new type. A row is a refund of a charge only while it's a
 * Refund, and its rest counts as income only while it's a Payback.
 */
export function retype(labels: Labels, type: RowType): Labels {
  const next = { ...labels, type };
  if (type !== "Refund") delete next.refundOf;
  if (type !== "Payback") delete next.restIsIncome;
  return next;
}

export function sameRef(a: ShareRef, b: ShareRef): boolean {
  if ("startingBalanceId" in a) return "startingBalanceId" in b && a.startingBalanceId === b.startingBalanceId;
  return "rowId" in b && a.rowId === b.rowId && a.person === b.person;
}

export function refPerson(ledger: Ledger, ref: ShareRef): string | undefined {
  if ("rowId" in ref) return ref.person;
  return ledger.startingBalances.find((b) => b.id === ref.startingBalanceId)?.person;
}

/** The charge a row refunds, while it's a live Refund of one. */
const refundedBy = (ledger: Ledger, r: Row): RowId | undefined => (!r.removed && ledger.labels[r.id]?.type === "Refund" ? ledger.labels[r.id]?.refundOf : undefined);

/** Every charge that has a refund (a Refund of it, not dropped by the bank): the one definition the screens and the write path share. */
export function refundedCharges(ledger: Ledger): Set<RowId> {
  return new Set(ledger.rows.flatMap((r) => {
    const charge = refundedBy(ledger, r);
    return charge === undefined ? [] : [charge];
  }));
}

/** Refund rows that shrink `rowId`'s shares, in ledger order. */
export function refundsOf(ledger: Ledger, rowId: RowId): Row[] {
  return ledger.rows.filter((r) => refundedBy(ledger, r) === rowId);
}

/**
 * Whether a settlement counts: not while a row it goes through was dropped by the bank. Its share's row (a starting
 * balance has none), and for a link the payment it came from too. The one definition of what's paid back: what's
 * settled on a share, what's linked from a payment, a person's card and every check read it. A settlement that
 * doesn't count stays where it is, so it counts again when the bank sends the dropped row under a new id
 * (`carryOver` moves it there), and screens flag it (`droppedSettlements`). A row that isn't in the ledger at all
 * isn't dropped: a screen's slice leaves out rows it doesn't show (and keeps every dropped one a settlement it holds
 * goes through), and a whole ledger never has a settlement on a missing row (`check`, and the write path's checks).
 */
export function settlementCounts(s: Settlement, row: (rowId: RowId) => Row | undefined): boolean {
  const live = (rowId: RowId) => row(rowId)?.removed !== true;
  if ("rowId" in s.share && !live(s.share.rowId)) return false;
  return s.kind !== "link" || live(s.paymentRowId);
}

/**
 * Settlements that don't count because the bank dropped a row they go through (`settlementCounts`): a payback linked to a
 * purchase the bank dropped, a purchase paid back by a payment the bank dropped (a reversed Zelle), or cash on a
 * purchase the bank dropped. What they settled is open again, and what they linked is "$X left" again; screens
 * show each so you can relink it. On me isn't listed: it moved your own spend on a row that counts nowhere now.
 */
export function droppedSettlements(ledger: Ledger, at: LedgerIndex = indexLedger(ledger)): Exclude<Settlement, { kind: "onMe" }>[] {
  return ledger.settlements.filter((s): s is Exclude<Settlement, { kind: "onMe" }> => s.kind !== "onMe" && !settlementCounts(s, at.row));
}

/** A share's key: one per row and person, or per starting balance. */
export const refKey = (ref: ShareRef) => ("startingBalanceId" in ref ? `b:${ref.startingBalanceId}` : `r:${ref.rowId}:${ref.person}`);

/**
 * One ledger's lookups, built in a single pass: rows by id, each charge's
 * live refunds (in ledger order), what's settled on each share, and what's
 * linked from each payment. A check over the whole ledger reads these instead
 * of scanning every row for every row, so it grows with the ledger, not with
 * its square. Same answers as `scanLedger`, which finds each by scanning:
 * pass one to a lookup in a loop (`owedOn`, `leftOnPayment`).
 */
export interface LedgerIndex {
  row: (rowId: RowId) => Row | undefined;
  refundsOf: (rowId: RowId) => Row[];
  settledOn: (ref: ShareRef) => Cents;
  linkedFrom: (paymentRowId: RowId) => Cents;
}

/** The same lookups by scanning, for one question (no index to build). */
export const scanLedger = (ledger: Ledger): LedgerIndex => ({
  row: (rowId) => findRow(ledger, rowId),
  refundsOf: (rowId) => refundsOf(ledger, rowId),
  settledOn: (ref) => settledOn(ledger, ref),
  linkedFrom: (paymentRowId) => sum(ledger.settlements.filter((s) => s.kind === "link" && s.paymentRowId === paymentRowId && settlementCounts(s, (id) => findRow(ledger, id))).map((s) => s.amount)),
});

export function indexLedger(ledger: Ledger): LedgerIndex {
  const rows = new Map<RowId, Row>();
  const refunds = new Map<RowId, Row[]>();
  for (const r of ledger.rows) {
    // The first row with an id, as findRow finds it.
    if (!rows.has(r.id)) rows.set(r.id, r);
    const charge = refundedBy(ledger, r);
    if (charge === undefined) continue;
    const list = refunds.get(charge);
    if (list) list.push(r);
    else refunds.set(charge, [r]);
  }
  const settled = new Map<string, Cents>();
  const linked = new Map<RowId, Cents>();
  const row = (rowId: RowId) => rows.get(rowId);
  for (const s of ledger.settlements) {
    if (!settlementCounts(s, row)) continue;
    settled.set(refKey(s.share), (settled.get(refKey(s.share)) ?? 0) + s.amount);
    if (s.kind === "link") linked.set(s.paymentRowId, (linked.get(s.paymentRowId) ?? 0) + s.amount);
  }
  return {
    row,
    refundsOf: (rowId) => refunds.get(rowId) ?? [],
    settledOn: (ref) => settled.get(refKey(ref)) ?? 0,
    linkedFrom: (paymentRowId) => linked.get(paymentRowId) ?? 0,
  };
}

/**
 * What a share has someone owing you, before any settlement: their part of a
 * Spending row (as positive cents) less their part of its refunds, or a
 * starting balance. A Refund of no particular row lowers what they owe by
 * their part of it (a negative amount); a Refund of a row is already folded
 * into that row's shares. Your own shares and other rows owe nothing.
 */
export function owedOn(ledger: Ledger, ref: ShareRef, at: LedgerIndex = scanLedger(ledger)): Cents {
  if ("startingBalanceId" in ref) {
    return ledger.startingBalances.find((b) => b.id === ref.startingBalanceId)?.amount ?? 0;
  }
  if (ref.person === ME) return 0;
  const row = at.row(ref.rowId);
  if (!row || row.removed) return 0;
  const labels = effectiveLabels(ledger, row);
  const share = labels.shares.find((s) => s.person === ref.person);
  if (!share) return 0;
  if (labels.type === "Refund" && labels.refundOf === undefined) return -share.amount;
  if (labels.type !== "Spending") return 0;
  return -share.amount - refundedOn(ledger, ref, at);
}

/**
 * Someone's part of the refunds of a row (positive cents): what the refunds
 * took off their share. "Sam's share $50.00 − $20.00 refund = owes $30.00".
 * Works for your own share too (your spend on the row drops by it).
 */
export function refundedOn(ledger: Ledger, ref: { rowId: RowId; person: PersonId }, at: LedgerIndex = scanLedger(ledger)): Cents {
  return sum(at.refundsOf(ref.rowId).map((r) => ledger.labels[r.id]?.shares.find((s) => s.person === ref.person)?.amount ?? 0));
}

/** What counts as settled on a share (`settlementCounts`): linked, paid in cash or put on you. */
export function settledOn(ledger: Ledger, ref: ShareRef): Cents {
  return sum(countingOn(ledger, ref).map((s) => s.amount));
}

/** The settlements on a share that count (`settlementCounts`), in ledger order. */
const countingOn = (ledger: Ledger, ref: ShareRef) => ledger.settlements.filter((s) => sameRef(s.share, ref) && settlementCounts(s, (id) => findRow(ledger, id)));

/**
 * How a share was settled, by kind: paid back (linked, or paid in cash) and
 * put on you. The one place screens read a share's status from, so "on me"
 * never reads as "paid back".
 */
export function settledBy(ledger: Ledger, ref: ShareRef): { paidBack: Cents; onMe: Cents } {
  const mine = countingOn(ledger, ref);
  return {
    paidBack: sum(mine.filter((s) => s.kind !== "onMe").map((s) => s.amount)),
    onMe: sum(mine.filter((s) => s.kind === "onMe").map((s) => s.amount)),
  };
}

/** What's still open on a share: owed, less what's been linked, paid in cash or put on you. */
export function openOn(ledger: Ledger, ref: ShareRef, at: LedgerIndex = scanLedger(ledger)): Cents {
  return owedOn(ledger, ref, at) - at.settledOn(ref);
}

/** Every share ref that can owe you: other people's shares on rows, and starting balances. */
export function allRefs(ledger: Ledger): ShareRef[] {
  const rowRefs = ledger.rows.flatMap((row) =>
    effectiveLabels(ledger, row)
      .shares.filter((s) => s.person !== ME)
      .map((s): ShareRef => ({ rowId: row.id, person: s.person })),
  );
  return [...rowRefs, ...ledger.startingBalances.map((b): ShareRef => ({ startingBalanceId: b.id }))];
}

/**
 * Recomputes the shares of every refund of `rowId` after its shares changed:
 * each refund, in ledger order, shrinks what's left of each share in
 * proportion. A refund never takes a share below zero.
 */
export function reapplyRefunds(ledger: Ledger, rowId: RowId): Ledger {
  const row = findRow(ledger, rowId);
  if (!row) return ledger;
  const refunds = refundsOf(ledger, rowId);
  if (refunds.length === 0) return ledger;
  const base = effectiveLabels(ledger, row).shares;
  const net = base.map((s) => -s.amount);
  const labels = { ...ledger.labels };
  for (const refund of refunds) {
    const parts = proportionalParts(refund.amount, net);
    parts.forEach((p, i) => (net[i] = (net[i] ?? 0) - p));
    const shares: Share[] = base.map((s, i) => ({ person: s.person, amount: parts[i] ?? 0 }));
    const existing = labels[refund.id];
    if (existing) labels[refund.id] = { ...existing, mode: "custom", shares };
  }
  return { ...ledger, labels };
}

/**
 * After shares on `rowIds` changed, any share now holding more settlements
 * than it owes lets go of whole settlements, newest first, until it fits.
 * They come loose and are returned, never silently re-applied elsewhere.
 */
export function trimSettlements(ledger: Ledger, rowIds: readonly RowId[]): { ledger: Ledger; loose: Settlement[] } {
  const loose = new Set<Settlement>();
  for (const ref of new Set(ledger.settlements.map((s) => s.share))) {
    if (!("rowId" in ref) || !rowIds.includes(ref.rowId)) continue;
    // A share that's gone lets go of everything on it, what counts nowhere too: a settlement is always on a share.
    const row = findRow(ledger, ref.rowId);
    if (!row || !effectiveLabels(ledger, row).shares.some((s) => s.person === ref.person)) {
      for (const s of ledger.settlements) if (sameRef(s.share, ref)) loose.add(s);
      continue;
    }
    // Only what counts holds a share (`settlementCounts`): a payback from a payment the bank dropped holds nothing.
    const onShare = countingOn(ledger, ref).filter((s) => !loose.has(s));
    let settled = sum(onShare.map((s) => s.amount));
    const owed = owedOn(ledger, ref);
    for (const s of onShare.reverse()) {
      if (settled <= owed) break;
      loose.add(s);
      settled -= s.amount;
    }
  }
  return {
    ledger: { ...ledger, settlements: ledger.settlements.filter((s) => !loose.has(s)) },
    loose: ledger.settlements.filter((s) => loose.has(s)),
  };
}

/**
 * Links from a payment past its amount (it posted for less) let go, newest
 * first, until the rest fit. They come loose and are returned.
 */
export function trimPayment(ledger: Ledger, paymentRowId: RowId): { ledger: Ledger; loose: Settlement[] } {
  const amount = Math.max(0, findRow(ledger, paymentRowId)?.amount ?? 0);
  // Only what counts uses the payment (`settlementCounts`): a link to a purchase the bank dropped uses none of it.
  const links = ledger.settlements.filter((s) => s.kind === "link" && s.paymentRowId === paymentRowId && settlementCounts(s, (id) => findRow(ledger, id)));
  let linked = sum(links.map((s) => s.amount));
  const loose = new Set<Settlement>();
  for (const s of [...links].reverse()) {
    if (linked <= amount) break;
    loose.add(s);
    linked -= s.amount;
  }
  return {
    ledger: { ...ledger, settlements: ledger.settlements.filter((s) => !loose.has(s)) },
    loose: links.filter((s) => loose.has(s)),
  };
}

/**
 * Refunds of `rowId` past its amount (it posted for less) let go, newest
 * first, until the rest fit. Their labels are cleared, so each is unsorted
 * money in again; their row ids are returned.
 */
export function trimRefunds(ledger: Ledger, rowId: RowId): { ledger: Ledger; loose: RowId[] } {
  const row = findRow(ledger, rowId);
  const room = Math.max(0, -(row?.amount ?? 0));
  const refunds = refundsOf(ledger, rowId);
  let refunded = sum(refunds.map((r) => r.amount));
  const loose: RowId[] = [];
  for (const r of [...refunds].reverse()) {
    if (refunded <= room) break;
    loose.unshift(r.id);
    refunded -= r.amount;
  }
  if (loose.length === 0) return { ledger, loose };
  const labels = Object.fromEntries(Object.entries(ledger.labels).filter(([id]) => !loose.includes(id)));
  return { ledger: { ...ledger, labels }, loose };
}
