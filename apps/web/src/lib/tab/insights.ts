/**
 * Insights: what a month or a year cost you, against the one before, by
 * category, by month and by place (`InsightsView`, worked out on the server by
 * `lib/server/screens/insights.ts`, every number the ledger's). And the words
 * and links around its numbers: where each one opens Activity, listing exactly
 * the payments that add up to it (`counts=yourSpend` and the number's own
 * filter), and its address. No money math here.
 */
import { UNCATEGORIZED, type Cents, type CategoryId, type LocalDate } from "@tab/ledger";

import { shortMonth } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { CategoryColor } from "@/lib/labels/state";

import { periodFilters } from "./home";
import { periodAround, periodFrom, switchPeriod, type Period } from "./period";
import { filtersToQuery, NO_CATEGORY, type Filters } from "./views";

/** Insights shows a month or a year. */
export type InsightsKind = "month" | "year";
export const insightsKinds: { value: InsightsKind; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

/** Top places shown for a period, and for a category. */
export const TOP_PLACES = 8;
export const CATEGORY_PLACES = 5;

/** A category line: a group on Home (a top category, or UNCATEGORIZED) or a subcategory, this period and the one before. */
export interface InsightsLine {
  /** A category id, or UNCATEGORIZED for payments with none. */
  key: string;
  name: string;
  color: CategoryColor | null;
  now: Cents;
  before: Cents;
  change: Cents;
  /** Payments behind `now`, and behind `before`. */
  payments: number;
  paymentsBefore: number;
  /** Its percent of the period's your spend, in tenths (the Year view); none when the period's your spend is $0 or less. ("Percent", never "share": a share is one person's part of a row.) */
  percent: number | null;
  /** Only for the category's own payments (on the parent itself, not in a subcategory): Activity's `own`. */
  own?: boolean;
}

/** One month's bar: its your spend, or none for a month still to come (or before your history starts). */
export interface InsightsMonth {
  month: string;
  /** `YYYY-MM-01`, the first day. */
  from: LocalDate;
  to: LocalDate;
  yourSpend: Cents | null;
  payments: number;
}

/** A place (a merchant, as `nameKey` compares names) and what you spent there. */
export interface InsightsPlace {
  /** `nameKey` of its name: Activity's `place`. */
  key: string;
  /** Its name as the newest payment there writes it. */
  name: string;
  /** The category most of its your spend is in. */
  category: string | null;
  yourSpend: Cents;
  payments: number;
}

/**
 * The months the chart shows (twelve): a year's own months, or for a month the twelve months up to and including it
 * (never a calendar year, which on Jan 1 would be one empty month), and their average over the months that are over
 * since your history began (a month still under way would pull it down: it's drawn, not averaged).
 */
export interface InsightsTrend {
  /** The first month's first day and the last month's last day. */
  from: LocalDate;
  to: LocalDate;
  months: InsightsMonth[];
  /** What the months add up to. */
  total: Cents;
  average: Cents | null;
  /** How many months the average is over. */
  averageOver: number;
  /** For a month that's over: how far it is from the average (below $0: under it); none for a year, a month under way, or with nothing to compare. */
  vsAverage: Cents | null;
}

/** One category opened: its number this period and the one before, its year, its subcategories and its places. */
export interface InsightsCategory {
  line: InsightsLine;
  /** For a subcategory: the category it's under (its page's way back). */
  parent: { key: CategoryId; name: string } | null;
  trend: InsightsTrend;
  /** Its subcategories (and its own payments, not in one), this period against the one before. Empty with none. */
  subs: InsightsLine[];
  places: InsightsPlace[];
}

export interface InsightsView {
  period: Period;
  /**
   * What everything is compared with (`comparedRange`): the period before (last month, last year), or while this one
   * is still under way, the same days of it (Dec 1 – Dec 15, a custom period), so early in a month nothing reads "less".
   */
  previous: Period;
  /** The period is still under way: `previous` is the same days of the one before, and its number is so far. */
  soFar: boolean;
  yourSpend: Cents;
  payments: number;
  /** Your spend the period before, and how far this period moved from it. */
  before: Cents;
  change: Cents;
  /** The category (a line's key) that moved most the way the whole did, and whether it's most of it. */
  lead: { key: string; mostOf: boolean } | null;
  /** Every category in either period, biggest this period first. */
  lines: InsightsLine[];
  trend: InsightsTrend;
  places: InsightsPlace[];
  /** The category asked for (`c`), opened. */
  category: InsightsCategory | null;
  beforeTab: "all" | "some" | "none";
  /** No bank or Venmo connected yet. */
  noAccounts: boolean;
}

// ---------------------------------------------------------------- the address

/** Insights' period and category from its address: this month when it names none; a week, quarter or range shows as the month of its day nearest today (`switchPeriod`, as Home's switch lands). */
export function insightsFrom(params: URLSearchParams, today: LocalDate): { period: Period; category: CategoryId | null } {
  const asked = periodFrom(params, today);
  const period = asked.kind === "year" || asked.kind === "month" ? asked : switchPeriod(asked, "month", today);
  const category = params.get("c");
  return { period, category: category && category.length <= 64 ? category : null };
}

/** Insights' address for a period and a category: plain `/insights` for this month with none. */
export function insightsHref(period: Period, today: LocalDate, category: CategoryId | null = null): string {
  const params = new URLSearchParams();
  if (!(period.kind === "month" && period.from === periodAround("month", today).from)) {
    params.set("p", period.kind);
    params.set("from", period.from);
  }
  if (category) params.set("c", category);
  const query = params.toString();
  return query ? `/insights?${query}` : "/insights";
}

// ---------------------------------------------------------------- what each number opens

/** The Activity filters a category line's payments are: a top category (with its subcategories), one subcategory, a category's own, or No category. */
export function lineFilters(line: Pick<InsightsLine, "key" | "own">): Partial<Filters> {
  if (line.key === UNCATEGORIZED) return { category: NO_CATEGORY };
  return line.own ? { category: line.key, own: true } : { category: line.key };
}

/**
 * Activity listing exactly the payments behind one of Insights' numbers: your spend over `period`, narrowed by
 * `more` (a category line's filters, a place). The list's total is the number (the same `rowTotals`).
 */
export const activityHref = (period: Period, more: Partial<Filters> = {}) =>
  `/activity${filtersToQuery(periodFilters(period, { counts: "yourSpend", ...more }))}`;

// ---------------------------------------------------------------- words

/** The chart's months in words: "2026" for a calendar year, else their span ("Feb 2026 – Jan 2027"). */
export function trendLabel(trend: Pick<InsightsTrend, "from" | "to">): string {
  const [fy, ty] = [trend.from.slice(0, 4), trend.to.slice(0, 4)];
  if (fy === ty && trend.from.slice(5) === "01-01" && trend.to.slice(5) === "12-31") return fy;
  return `${shortMonth(trend.from)} ${fy} – ${shortMonth(trend.to)} ${ty}`;
}

/** A move in words, always as an amount: "$486.20 less", "$22.24 more" (the lead: "Most of it: Gifts, $42.18 more", never "new"). */
export function moveWords(change: Cents): string {
  return change === 0 ? "same" : `${formatCents(Math.abs(change))} ${change > 0 ? "more" : "less"}`;
}

/** A change in words: "$112.45 less", "$22.24 more", "same", or "new" for spend where there was none. Money stays ink, so the word carries the direction. */
export function changeWords(line: Pick<InsightsLine, "now" | "before" | "change">): string {
  if (line.change === 0) return "same";
  if (line.before === 0 && line.now > 0) return "new";
  return moveWords(line.change);
}

/** A percent in tenths, in words: 616 → "61.6%". */
export function percentWords(tenths: number): string {
  const sign = tenths < 0 ? "−" : "";
  const size = Math.abs(tenths);
  return `${sign}${Math.floor(size / 10)}.${size % 10}%`;
}
