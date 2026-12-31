/**
 * What Home shows for a period, read from what the server read (`readTab`).
 * Every number comes from the ledger (`totals`, `spendGroups`, owed to you,
 * "$X left"); this only picks them out and names them.
 */
import { daysBetween, NEW_YORK, spendGroups, totals, UNCATEGORIZED, type Cents, type LocalDate, type Totals } from "@tab/ledger";

import { openShares } from "@/lib/labels/sheets";
import type { Category } from "@/lib/labels/state";
import type { TabView } from "@/lib/server/labels/read";

import { beforeTab, type Period } from "./period";
import { filterRows, findCategory, NO_CATEGORY, noFilters, type Filters, type RowView } from "./views";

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
  /** Today's balance, all time: the same whatever the period. */
  owedToYou: Cents;
  /** "$X left": what's not linked yet across every payment (all time, like owed to you), and how many payments it's on. */
  moneyLeft: { cents: Cents; payments: number };
  recent: RowView[];
  beforeTab: "all" | "some" | "none";
  /** No bank or Venmo connected yet. */
  noAccounts: boolean;
  /** Who owes you today, most first: what for (their open shares, oldest first), and their Venmo username if saved. */
  owing: Owing[];
  /** The oldest share still open, and how many days ago it was. */
  oldest: { what: string; date: LocalDate; daysAgo: number } | null;
  /** Payments in the period that count as your spend, have no category, and aren't as the bank labeled them: how many, and what they add to your spend. */
  needCategory: { payments: number; cents: Cents };
}

export interface Owing {
  person: string;
  name: string;
  owes: Cents;
  /** "Ticketmaster + Bar Goto": each open share's row once, oldest first. */
  what: string;
  venmoHandle: string | null;
}

/** Activity's filters for a period's rows: what "See all" and a category open. */
export const periodFilters = (period: Period, more: Partial<Filters> = {}): Filters => ({
  ...noFilters,
  from: period.from,
  to: period.to,
  ...more,
});

export function homeView(tab: TabView, period: Period, today: LocalDate): HomeView {
  const { state } = tab;
  const t = totals(state.ledger, { from: period.from, to: period.to, tz: NEW_YORK });
  // A subcategory's spend counts toward its parent, as Activity's category filter shows it.
  const parentOf = Object.fromEntries(state.categories.flatMap((c) => (c.parentId ? [[c.id, c.parentId]] : [])));
  const { groups, other } = spendGroups(t.yourSpendByCategory, parentOf, TOP_CATEGORIES);
  const before = beforeTab(period, state.startDate);
  const open = openShares(state);
  const oldest = open
    .flatMap((p) => (p.owes > 0 ? p.shares : []))
    .filter((x) => x.date !== "")
    .reduce<(typeof open)[number]["shares"][number] | null>((a, b) => (a && a.date <= b.date ? a : b), null);
  return {
    totals: t,
    groups: groups.map((g) => ({
      ...g,
      category: g.categoryId === UNCATEGORIZED ? undefined : findCategory(state, g.categoryId),
    })),
    other,
    owedToYou: tab.owedToYou.total,
    moneyLeft: { cents: tab.moneyLeft.reduce((sum, m) => sum + m.left, 0), payments: tab.moneyLeft.length },
    recent: filterRows(tab, periodFilters(period)).slice(0, RECENT_ROWS),
    beforeTab: before,
    noAccounts: state.accounts.length === 0,
    owing: open
      .filter((p) => p.owes > 0)
      .sort((a, b) => b.owes - a.owes || a.name.localeCompare(b.name))
      .map((p) => ({
        person: p.person,
        name: p.name,
        owes: p.owes,
        what: [...new Set(p.shares.map((x) => x.what))].join(" + "),
        venmoHandle: tab.venmoHandles[p.person] ?? null,
      })),
    oldest: oldest ? { what: oldest.what, date: oldest.date, daysAgo: daysBetween(oldest.date, today) } : null,
    needCategory: needCategory(tab, period),
  };
}

/**
 * Home's "N payments ($X) need a category": exactly the period's No category
 * list (which leaves out rows as the bank labeled them), and the ledger's your
 * spend over those rows, so the nudge adds up to the list it opens.
 */
function needCategory(tab: TabView, period: Period): HomeView["needCategory"] {
  const rows = filterRows(tab, periodFilters(period, { category: NO_CATEGORY }));
  const t = totals(tab.state.ledger, { from: period.from, to: period.to, tz: NEW_YORK, rows: new Set(rows.map((v) => v.row.id)) });
  return { payments: rows.length, cents: t.yourSpendByCategory[UNCATEGORIZED] ?? 0 };
}
