/**
 * What Home shows for a period, read from what the server read (`readTab`).
 * Every number comes from the ledger (`totals`, `spendGroups`, owed to you,
 * "$X left"); this only picks them out and names them.
 */
import { NEW_YORK, spendGroups, totals, UNCATEGORIZED, type Cents, type Totals } from "@tab/ledger";

import type { Category } from "@/lib/labels/state";
import type { TabView } from "@/lib/server/labels/read";

import { beforeTab, type Period } from "./period";
import { filterRows, findCategory, noFilters, toReviewCount, type Filters, type RowView } from "./views";

/** The category bar shows this many categories; the rest go in Other. */
export const TOP_CATEGORIES = 5;
/** Recent rows on Home. */
export const RECENT_ROWS = 4;

export interface HomeGroup {
  /** A category id, or UNCATEGORIZED for rows with none. */
  categoryId: string;
  category: Category | undefined;
  yourSpend: Cents;
}

export interface HomeView {
  totals: Totals;
  groups: HomeGroup[];
  /** Your spend in every other category (it can be below $0 when refunds outweigh it). */
  other: Cents;
  toReview: number;
  /** Today's balance, all time: the same whatever the period. */
  owedToYou: Cents;
  /** "$X left": what's not linked yet across every payment (all time, like owed to you), and how many payments it's on. */
  moneyLeft: { cents: Cents; payments: number };
  recent: RowView[];
  beforeTab: "all" | "some" | "none";
  /** No bank or Venmo connected yet. */
  noAccounts: boolean;
}

/** Activity's filters for a period's rows: what "See all" and a category open. */
export const periodFilters = (period: Period, more: Partial<Filters> = {}): Filters => ({
  ...noFilters,
  from: period.from,
  to: period.to,
  ...more,
});

export function homeView(tab: TabView, period: Period): HomeView {
  const { state } = tab;
  const t = totals(state.ledger, { from: period.from, to: period.to, tz: NEW_YORK });
  // A subcategory's spend counts toward its parent, as Activity's category filter shows it.
  const parentOf = Object.fromEntries(state.categories.flatMap((c) => (c.parentId ? [[c.id, c.parentId]] : [])));
  const { groups, other } = spendGroups(t.yourSpendByCategory, parentOf, TOP_CATEGORIES);
  return {
    totals: t,
    groups: groups.map((g) => ({
      ...g,
      category: g.categoryId === UNCATEGORIZED ? undefined : findCategory(state, g.categoryId),
    })),
    other,
    toReview: toReviewCount(tab),
    owedToYou: tab.owedToYou.total,
    moneyLeft: { cents: tab.moneyLeft.reduce((sum, m) => sum + m.left, 0), payments: tab.moneyLeft.length },
    recent: filterRows(tab, periodFilters(period)).slice(0, RECENT_ROWS),
    beforeTab: beforeTab(period, state.startDate),
    noAccounts: state.accounts.length === 0,
  };
}
