import { purchaseDate, type TimeZone } from "./dates";
import { allRefs, effectiveLabels, indexLedger, type LedgerIndex, owedOn, refPerson, sameRef } from "./ledger";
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
 * Transfers count nowhere; paybacks change none of these.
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

function inRange(row: Row, range: Range): boolean {
  if (range.rows && !range.rows.has(row.id)) return false;
  const day = purchaseDate(row, range.tz);
  return (range.from === undefined || day >= range.from) && (range.to === undefined || day <= range.to);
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
  const addSpend = (category: CategoryId | null, amount: Cents, pending: boolean) => {
    const key = category ?? UNCATEGORIZED;
    t.yourSpend += amount;
    t.yourSpendByCategory[key] = (t.yourSpendByCategory[key] ?? 0) + amount;
    if (pending) t.pending.yourSpend += amount;
  };
  const at = indexLedger(ledger);
  for (const row of ledger.rows) {
    if (row.removed || !inRange(row, range)) continue;
    const labels = effectiveLabels(ledger, row);
    if (labels.type === "Income") t.income += row.amount;
    if (labels.type === "Payback" && labels.restIsIncome) t.income += leftOnPayment(ledger, row.id, at);
    if (labels.type !== "Spending" && labels.type !== "Refund") continue;
    t.totalPaid -= row.amount;
    if (row.pending) t.pending.totalPaid -= row.amount;
    for (const share of labels.shares) {
      if (share.person === ME) addSpend(labels.categoryId, -share.amount, row.pending);
      else t.paidForOthers -= share.amount;
    }
    // "On me" moves a share from paid for others into your spend; total paid stays.
    const onMe = sum(
      ledger.settlements
        .filter((s) => s.kind === "onMe" && "rowId" in s.share && s.share.rowId === row.id)
        .map((s) => s.amount),
    );
    if (onMe !== 0) {
      t.paidForOthers -= onMe;
      addSpend(labels.categoryId, onMe, row.pending);
    }
  }
  return t;
}

/**
 * One person's card, all time:
 * - paidFor: their shares you paid (less refunds) plus any starting balance, less what you put on you.
 * - paidBack: linked to their shares (whoever sent it) or paid in cash.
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
  const settled = (kind: "link" | "cash" | "onMe") =>
    sum(
      ledger.settlements
        .filter((s) => s.kind === kind && refs.some((ref) => sameRef(ref, s.share)))
        .map((s) => s.amount),
    );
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

/**
 * Your spend by category for the bar: each subcategory rolled into its
 * parent (`parentOf`), the biggest `top` groups by your spend, and the rest
 * added up as `other`. Groups at $0 or less (a refund bigger than the
 * month's spend) go to `other`, so the bar only shows money spent. The
 * groups and `other` always add up to the range's your spend.
 */
export function spendGroups(
  byCategory: Record<CategoryId, Cents>,
  parentOf: Record<CategoryId, CategoryId>,
  top: number,
): { groups: SpendGroup[]; other: Cents } {
  const rolled = new Map<CategoryId, Cents>();
  for (const [id, amount] of Object.entries(byCategory)) {
    const group = parentOf[id] ?? id;
    rolled.set(group, (rolled.get(group) ?? 0) + amount);
  }
  const sorted = [...rolled]
    .map(([categoryId, yourSpend]) => ({ categoryId, yourSpend }))
    .sort((a, b) => b.yourSpend - a.yourSpend || (a.categoryId < b.categoryId ? -1 : 1));
  const groups = sorted.filter((g) => g.yourSpend > 0).slice(0, top);
  const other = sum(sorted.filter((g) => !groups.includes(g)).map((g) => g.yourSpend));
  return { groups, other };
}
