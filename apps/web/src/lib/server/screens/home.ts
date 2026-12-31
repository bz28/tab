import "server-only";

import { daysBetween, NEW_YORK, spendGroups, totals, UNCATEGORIZED, type LocalDate } from "@tab/ledger";

import { openShares } from "@/lib/labels/sheets";
import type { TabRead } from "@/lib/server/labels/read";
import { periodFilters, RECENT_ROWS, TOP_CATEGORIES, type HomeView } from "@/lib/tab/home";
import { beforeTab, type Period } from "@/lib/tab/period";
import { findCategory, NO_CATEGORY, parentsOf } from "@/lib/tab/views";

import { filterRows } from "./activity";

/**
 * What Home shows for a period, worked out on the server from your whole state: every number is the ledger's
 * (`totals`, `spendGroups`, owed to you, "$X left"); this only picks them out and names them. Home gets this,
 * never the rows behind it.
 */
export function homeView(tab: TabRead, period: Period, today: LocalDate): HomeView {
  const { state } = tab;
  const t = totals(state.ledger, { from: period.from, to: period.to, tz: NEW_YORK });
  // A subcategory's spend counts toward its parent, as Activity's category filter shows it.
  const { groups, other, rest } = spendGroups(t.yourSpendByCategory, parentsOf(state), TOP_CATEGORIES);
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
    otherGroups: rest.map((g) => g.categoryId),
    owedToYou: tab.owedToYou.total,
    moneyLeft: { cents: tab.moneyLeft.reduce((sum, m) => sum + m.left, 0), payments: tab.moneyLeft.length },
    // The latest that count: the half of a pair counted once is in Activity, not here.
    recent: filterRows(tab, periodFilters(period)).filter((v) => !v.hidden).slice(0, RECENT_ROWS),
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
function needCategory(tab: TabRead, period: Period): HomeView["needCategory"] {
  const rows = filterRows(tab, periodFilters(period, { category: NO_CATEGORY }));
  const t = totals(tab.state.ledger, { from: period.from, to: period.to, tz: NEW_YORK, rows: new Set(rows.map((v) => v.row.id)) });
  return { payments: rows.length, cents: t.yourSpendByCategory[UNCATEGORIZED] ?? 0 };
}

