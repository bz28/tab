import "server-only";

import {
  averageCents,
  byCategory,
  byCategoryGroup,
  byMonth,
  byPlace,
  changeOf,
  comparedRange,
  compareSpend,
  leadingChange,
  nameKey,
  NEW_YORK,
  purchaseDate,
  percentTenths,
  sameDayEarlier,
  placeNameOf,
  spendGroupOf,
  sum,
  totals,
  UNCATEGORIZED,
  underWay,
  within,
  yourSpendBy,
  type CategoryId,
  type LocalDate,
  type Range,
  type SpendChange,
} from "@tab/ledger";

import type { TabState } from "@/lib/labels/state";
import type { TabRead } from "@/lib/server/labels/read";
import { CATEGORY_PLACES, TOP_PLACES, type InsightsCategory, type InsightsLine, type InsightsMonth, type InsightsPlace, type InsightsTrend, type InsightsView } from "@/lib/tab/insights";
import { beforeTab, periodAround, shiftPeriod, type Period } from "@/lib/tab/period";
import { findCategory, parentsOf } from "@/lib/tab/views";

/**
 * What Insights shows for a month or a year, worked out on the server from your whole state. Every number is the
 * ledger's your spend: the period's is `totals` (Home's own number), and each breakdown is `yourSpendBy` over
 * `rowTotals`, the one definition both add up, so the parts add up to it exactly; `compareSpend`, `leadingChange`,
 * `averageCents` and `percentTenths` compare them. This only picks the parts and names them. The browser gets these
 * numbers, never the payments behind them; each one opens Activity for exactly those payments (`lib/tab/insights.ts`).
 */

const rangeOf = (p: { from: LocalDate; to: LocalDate }): Range => ({ from: p.from, to: p.to, tz: NEW_YORK });
type Keep = (categoryId: CategoryId | null) => boolean;
const everything: Keep = () => true;

/** A line for a part, named from your categories. */
function lineOf(state: TabState, c: SpendChange, whole: number, own = false): InsightsLine {
  const category = c.key === UNCATEGORIZED ? undefined : findCategory(state, c.key);
  return {
    key: c.key,
    // A category's own payments, beside its subcategories: "Other" (under "In Food & drink").
    name: own ? "Other" : c.key === UNCATEGORIZED ? "No category" : (category?.name ?? "A category"),
    color: category?.color ?? null,
    now: c.now,
    before: c.before,
    change: c.change,
    payments: c.payments,
    paymentsBefore: c.paymentsBefore,
    percent: percentTenths(c.now, whole),
    ...(own ? { own: true } : {}),
  };
}

/**
 * The twelve months the chart shows (of the payments `keep` takes): a year's own, or for a month the twelve up to and
 * including it. Each one's your spend, or none for a month after today's or before your first payment (not $0.00:
 * Tab didn't know it yet). The average is over the months that are over: not one still under way, which would read
 * low (Jan 1's $0.00 is a day, not a month).
 */
function trendOf(state: TabState, period: Period, today: LocalDate, keep: Keep): InsightsTrend {
  const last = period.kind === "year" ? periodAround("month", period.to) : periodAround("month", period.from);
  const first = periodAround("month", sameDayEarlier(last.from, 11));
  const range = rangeOf({ from: first.from, to: last.to });
  const parts = yourSpendBy(state.ledger, range, within(keep, byMonth(NEW_YORK)));
  const firstPayment = state.ledger.rows.reduce<string | null>((a, r) => {
    if (r.removed) return a;
    const month = purchaseDate(r, NEW_YORK).slice(0, 7);
    return a === null || month < a ? month : a;
  }, null);
  const thisMonth = today.slice(0, 7);
  const spans = [first];
  while (spans.length < 12) spans.push(shiftPeriod(spans.at(-1) ?? first, 1));
  const months: InsightsMonth[] = spans.map((p) => {
    const month = p.from.slice(0, 7);
    const part = parts.find((x) => x.key === month);
    const known = firstPayment !== null && month >= firstPayment && month <= thisMonth;
    return { month, from: p.from, to: p.to, yourSpend: known ? (part?.yourSpend ?? 0) : null, payments: part?.payments ?? 0 };
  });
  // Only months that aren't under way (`underWay`, the rule the comparison uses): future ones are none already.
  const counted = months.flatMap((m) => (m.yourSpend === null || underWay(m.from, m.to, today) ? [] : [m.yourSpend]));
  const average = averageCents(counted);
  // A month against the average: only a month that's over, with other months to compare it with.
  const month = period.kind === "month" ? months.find((m) => m.from === period.from) : undefined;
  const vsAverage = month !== undefined && !underWay(month.from, month.to, today) && month.yourSpend !== null && average !== null && counted.length > 1 ? changeOf(month.yourSpend, average) : null;
  return { from: first.from, to: last.to, months, total: sum(parts.map((p) => p.yourSpend)), average, averageOver: counted.length, vsAverage };
}

/** The top places by your spend in a range (of the payments `keep` takes), each with the category most of its your spend there is in. */
function placesOf(state: TabState, range: Range, top: number, keep: Keep): InsightsPlace[] {
  const ledger = state.ledger;
  const shown = yourSpendBy(ledger, range, within(keep, byPlace))
    .filter((p) => p.yourSpend > 0)
    .slice(0, top);
  const keys = new Set(shown.map((p) => p.key));
  // Each place's categories, biggest first: the first is the one its sub-line names.
  const kinds = yourSpendBy(ledger, range, (row, categoryId) => (keep(categoryId) && keys.has(nameKey(row.name)) ? JSON.stringify([nameKey(row.name), categoryId]) : null));
  return shown.map((p) => {
    const kind = kinds.map((k) => JSON.parse(k.key) as [string, CategoryId | null]).find(([place]) => place === p.key);
    const categoryId = kind?.[1] ?? null;
    return {
      key: p.key,
      // As its newest payment writes it: the same rule Activity's line names it by (`placeNameOf`).
      name: placeNameOf(ledger.rows, p.key, NEW_YORK) ?? p.key,
      category: categoryId ? (findCategory(state, categoryId)?.name ?? null) : null,
      yourSpend: p.yourSpend,
      payments: p.payments,
    };
  });
}

/**
 * One category opened (a top category, No category, or a subcategory): its line, its year, its subcategories (and
 * its own payments, not in one) against the period before, its places. None for a category that isn't yours.
 */
function categoryOf(state: TabState, period: Period, previous: Period, key: CategoryId, lines: InsightsLine[], whole: number, today: LocalDate): InsightsCategory | null {
  const parentOf = parentsOf(state);
  const category = key === UNCATEGORIZED ? undefined : findCategory(state, key);
  if (key !== UNCATEGORIZED && (!category || category.mergedInto)) return null;
  const parent = category?.parentId ? findCategory(state, category.parentId) : undefined;
  // A top category is its group (with its subcategories); a subcategory is only its own payments.
  const keep: Keep = parent ? (categoryId) => categoryId === key : (categoryId) => spendGroupOf(categoryId, parentOf) === key;
  const exact = (range: Range) => yourSpendBy(state.ledger, range, within(keep, byCategory));
  const zero: SpendChange = { key, now: 0, before: 0, change: 0, payments: 0, paymentsBefore: 0 };
  // At $0.00 both times when it has nothing in either (‹ › on its screen keeps it open).
  const line = parent
    ? lineOf(state, compareSpend(exact(rangeOf(period)), exact(rangeOf(previous)))[0] ?? zero, whole)
    : (lines.find((l) => l.key === key) ?? lineOf(state, zero, whole));
  // A category with no subcategories has nothing to break down: all its payments are its own.
  const hasSubs = !parent && key !== UNCATEGORIZED && state.categories.some((c) => c.parentId === key && !c.mergedInto);
  return {
    line,
    parent: parent ? { key: parent.id, name: parent.name } : null,
    trend: trendOf(state, period, today, keep),
    // Its own payments ("Other") after its subcategories, whatever their size, as Home puts Other last.
    subs: hasSubs
      ? compareSpend(exact(rangeOf(period)), exact(rangeOf(previous)))
          .map((c) => lineOf(state, c, line.now, c.key === key))
          .sort((a, b) => Number(!!a.own) - Number(!!b.own))
      : [],
    places: placesOf(state, rangeOf(period), CATEGORY_PLACES, keep),
  };
}

/** Insights for `period` (a month or a year), with `category` opened when it's one of its lines. `today` is New York's. */
export function insightsView(tab: TabRead, period: Period, category: CategoryId | null, today: LocalDate): InsightsView {
  const { state } = tab;
  const ledger = state.ledger;
  // The period before, or while this one is under way only the same days of it: one rule (`comparedRange`), in New York's today.
  const compared = comparedRange(period.from, period.to, period.kind === "year" ? 12 : 1, today);
  const previous: Period = { kind: compared.soFar ? "custom" : period.kind, from: compared.from, to: compared.to };
  const groups = byCategoryGroup(parentsOf(state));
  const now = yourSpendBy(ledger, rangeOf(period), groups);
  const parts = compareSpend(now, yourSpendBy(ledger, rangeOf(previous), groups));
  // Home's number for the same days: the lines add up to it (Y1).
  const yourSpend = totals(ledger, rangeOf(period)).yourSpend;
  const before = totals(ledger, rangeOf(previous)).yourSpend;
  const lines = parts.map((c) => lineOf(state, c, yourSpend));
  const lead = leadingChange(parts);
  return {
    period,
    previous,
    soFar: compared.soFar,
    yourSpend,
    payments: sum(now.map((p) => p.payments)),
    before,
    change: changeOf(yourSpend, before),
    lead: lead ? { key: lead.part.key, mostOf: lead.mostOf } : null,
    lines,
    trend: trendOf(state, period, today, everything),
    places: placesOf(state, rangeOf(period), TOP_PLACES, everything),
    category: category ? categoryOf(state, period, previous, category, lines, yourSpend, today) : null,
    beforeTab: beforeTab(period, state.startDate),
    noAccounts: state.accounts.length === 0,
  };
}
