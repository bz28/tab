import { countsInSpend } from "./added";
import { purchaseDate, type TimeZone } from "./dates";
import { allRefs, effectiveLabels, indexLedger, type LedgerIndex, owedOn, refKey, refPerson, settlementCounts } from "./ledger";
import { leftOnPayment } from "./links";
import { sum } from "./money";
import { ME, type CategoryId, type Cents, type Ledger, type LocalDate, type PersonId, type Row, type RowId } from "./types";

/**
 * A date range in the user's time zone, both ends included. Leave out
 * `from` or `to` for no limit on that side. Rows are bucketed by the day you
 * made the purchase (see `purchaseDate`).
 */
export interface Range {
  from?: LocalDate;
  to?: LocalDate;
  tz: TimeZone;
  /** Only these rows (a filtered list's), when given. */
  rows?: ReadonlySet<RowId>;
}

/**
 * What a range of rows cost. Spend figures are positive cents (a refund
 * lowers them); income is positive too.
 * - yourSpend: your shares, plus shares you put "on me".
 * - paidForOthers: other people's shares you paid, less what you put on you.
 * - totalPaid: what left your accounts for purchases; always yourSpend + paidForOthers.
 * - pending: the part of yourSpend and totalPaid still pending, so screens can mark it.
 * Transfers count nowhere; paybacks change none of these; a row you added
 * counts in none of the spend figures (`countsInSpend`), only in income.
 */
export interface Totals {
  yourSpend: Cents;
  paidForOthers: Cents;
  totalPaid: Cents;
  income: Cents;
  yourSpendByCategory: Record<CategoryId, Cents>;
  pending: { yourSpend: Cents; totalPaid: Cents };
}

/** The category key for rows with none. */
export const UNCATEGORIZED = "uncategorized";

/** Whether a row is in a range: its purchase day between the ends, and among `rows` when given. The one test every total and breakdown uses. */
export function inRange(row: Row, range: Range): boolean {
  if (range.rows && !range.rows.has(row.id)) return false;
  const day = purchaseDate(row, range.tz);
  return (range.from === undefined || day >= range.from) && (range.to === undefined || day <= range.to);
}

/**
 * What one row adds to each total, with `Totals`' signs: the one definition
 * `totals` adds up and Activity lists by (`addsTo`), so a number on Home and
 * the rows it opens can't drift apart. A row the bank removed adds nothing;
 * a row you added adds only income (`countsInSpend`).
 */
export interface RowTotals {
  yourSpend: Cents;
  paidForOthers: Cents;
  totalPaid: Cents;
  income: Cents;
  /** The category its your spend counts in (null: none). */
  categoryId: CategoryId | null;
  pending: boolean;
}

const NOTHING: Omit<RowTotals, "categoryId" | "pending"> = { yourSpend: 0, paidForOthers: 0, totalPaid: 0, income: 0 };

export function rowTotals(ledger: Ledger, row: Row, at: LedgerIndex = indexLedger(ledger)): RowTotals {
  const labels = effectiveLabels(ledger, row);
  const t: RowTotals = { ...NOTHING, categoryId: labels.categoryId, pending: row.pending };
  if (row.removed) return t;
  if (labels.type === "Income") t.income += row.amount;
  if (labels.type === "Payback" && labels.restIsIncome) t.income += leftOnPayment(ledger, row.id, at);
  if (labels.type !== "Spending" && labels.type !== "Refund") return t;
  // Money you added left your bank already (the ATM withdrawal): it counts there, never twice.
  if (!countsInSpend(row)) return t;
  t.totalPaid -= row.amount;
  for (const share of labels.shares) {
    if (share.person === ME) t.yourSpend -= share.amount;
    else t.paidForOthers -= share.amount;
  }
  // "On me" moves a share from paid for others into your spend; total paid stays.
  const onMe = sum(
    ledger.settlements.filter((s) => s.kind === "onMe" && "rowId" in s.share && s.share.rowId === row.id).map((s) => s.amount),
  );
  t.paidForOthers -= onMe;
  t.yourSpend += onMe;
  return t;
}

/** One of Home's numbers, by name: what Activity's `counts` filter lists the rows of. */
export type Counted = "yourSpend" | "totalPaid" | "paidForOthers" | "pending";
export const COUNTED: readonly Counted[] = ["yourSpend", "totalPaid", "paidForOthers", "pending"];

/** What a row adds to one of Home's numbers (`pending` is the pending part of your spend, as Home shows it). 0: it isn't counted there. */
export function addsTo(t: RowTotals, counted: Counted): Cents {
  return counted === "pending" ? (t.pending ? t.yourSpend : 0) : t[counted];
}

/** One of Home's numbers out of a range's totals: the sum of `addsTo` over its rows. */
export function countedIn(t: Totals, counted: Counted): Cents {
  return counted === "pending" ? t.pending.yourSpend : t[counted];
}

export function totals(ledger: Ledger, range: Range): Totals {
  const t: Totals = {
    yourSpend: 0,
    paidForOthers: 0,
    totalPaid: 0,
    income: 0,
    yourSpendByCategory: {},
    pending: { yourSpend: 0, totalPaid: 0 },
  };
  const at = indexLedger(ledger);
  for (const row of ledger.rows) {
    if (row.removed || !inRange(row, range)) continue;
    const r = rowTotals(ledger, row, at);
    t.yourSpend += r.yourSpend;
    t.paidForOthers += r.paidForOthers;
    t.totalPaid += r.totalPaid;
    t.income += r.income;
    if (r.yourSpend !== 0) {
      const key = r.categoryId ?? UNCATEGORIZED;
      t.yourSpendByCategory[key] = (t.yourSpendByCategory[key] ?? 0) + r.yourSpend;
    }
    if (r.pending) {
      t.pending.yourSpend += r.yourSpend;
      t.pending.totalPaid += r.totalPaid;
    }
  }
  return t;
}

/**
 * One person's card, all time:
 * - paidFor: their shares you paid (less refunds) plus any starting balance, less what you put on you.
 * - paidBack: linked to their shares (whoever sent it) or paid in cash, while it counts (`settlementCounts`).
 * - onMe: shown for interest; already in your spend, not in paidFor.
 * - owesYou: paidFor − paidBack, a balance as of today.
 */
export interface PersonCard {
  person: PersonId;
  paidFor: Cents;
  paidBack: Cents;
  onMe: Cents;
  owesYou: Cents;
}

export function personCard(ledger: Ledger, person: PersonId, at: LedgerIndex = indexLedger(ledger)): PersonCard {
  const refs = allRefs(ledger).filter((ref) => refPerson(ledger, ref) === person);
  const theirs = new Set(refs.map(refKey));
  // Only what counts (`settlementCounts`): a payback through a row the bank dropped pays nothing back.
  const counting = ledger.settlements.filter((s) => theirs.has(refKey(s.share)) && settlementCounts(s, at.row));
  const settled = (kind: "link" | "cash" | "onMe") => sum(counting.filter((s) => s.kind === kind).map((s) => s.amount));
  const onMe = settled("onMe");
  const paidFor = sum(refs.map((ref) => owedOn(ledger, ref, at))) - onMe;
  const paidBack = settled("link") + settled("cash");
  return { person, paidFor, paidBack, onMe, owesYou: paidFor - paidBack };
}

/** Owed to you: everyone's balance as of today, all time, starting balances included. */
export function owedToYou(ledger: Ledger): { total: Cents; byPerson: Record<PersonId, Cents> } {
  const byPerson: Record<PersonId, Cents> = {};
  const at = indexLedger(ledger);
  for (const p of ledger.people) if (p.id !== ME) byPerson[p.id] = personCard(ledger, p.id, at).owesYou;
  return { total: sum(Object.values(byPerson)), byPerson };
}

/** One slice of the category bar: a category (subcategories rolled into it), or every row with none. */
export interface SpendGroup {
  categoryId: CategoryId;
  yourSpend: Cents;
}

/** The group a category's your spend rolls into on Home: its parent, itself, or UNCATEGORIZED for none. */
export function spendGroupOf(categoryId: CategoryId | null, parentOf: Record<CategoryId, CategoryId>): CategoryId {
  return categoryId === null ? UNCATEGORIZED : (parentOf[categoryId] ?? categoryId);
}

/**
 * Your spend by category for the bar: each subcategory rolled into its
 * parent (`parentOf`), the biggest `top` groups by your spend, and the rest
 * added up as `other`. Groups at $0 or less (a refund bigger than the
 * month's spend) go to `other`, so the bar only shows money spent. The
 * groups and `other` always add up to the range's your spend; `rest` is the
 * groups in Other, which Home's Other line opens.
 */
export function spendGroups(
  byCategory: Record<CategoryId, Cents>,
  parentOf: Record<CategoryId, CategoryId>,
  top: number,
): { groups: SpendGroup[]; other: Cents; rest: SpendGroup[] } {
  const rolled = new Map<CategoryId, Cents>();
  for (const [id, amount] of Object.entries(byCategory)) {
    const group = spendGroupOf(id === UNCATEGORIZED ? null : id, parentOf);
    rolled.set(group, (rolled.get(group) ?? 0) + amount);
  }
  const sorted = [...rolled]
    .map(([categoryId, yourSpend]) => ({ categoryId, yourSpend }))
    .sort((a, b) => b.yourSpend - a.yourSpend || (a.categoryId < b.categoryId ? -1 : 1));
  const groups = sorted.filter((g) => g.yourSpend > 0).slice(0, top);
  const rest = sorted.filter((g) => !groups.includes(g));
  return { groups, other: sum(rest.map((g) => g.yourSpend)), rest };
}
