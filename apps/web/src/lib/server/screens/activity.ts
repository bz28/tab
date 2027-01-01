import "server-only";

import { addsTo, COUNTED, countedIn, indexLedger, nameKey, NEW_YORK, placeNameOf, rowTotals, spendGroupOf, totals, UNCATEGORIZED, type Cents, type Counted, type RowTotals } from "@tab/ledger";

import { accountWords, type TabState } from "@/lib/labels/state";
import { formatCents } from "@/lib/money";
import type { TabRead } from "@/lib/server/labels/read";
import type { ActivityPage } from "@/lib/tab/screen";
import { ACTIVITY_MOST, ACTIVITY_PAGE, amountMatches, byMonth, filtersFrom, isSplit, NO_CATEGORY, orderOf, parentsOf, peopleOn, placeOf, rowView, type Filters, type Place, type RowView } from "@/lib/tab/views";


function matches(state: TabState, view: RowView, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    view.row.name,
    // "alex" finds Los Tacos when Alex has a share of it, not only rows with Alex in the name.
    ...peopleOn(state, view).map((id) => state.ledger.people.find((p) => p.id === id)?.name ?? ""),
    view.note ?? "",
    view.row.venmoNote ?? "",
    view.category?.name ?? "",
    // "cash" finds what you added and paid in cash; "chase" finds the bank a list names ("Chase ··4821").
    accountWords(view.account, view.row),
    accountWords(view.account, view.row, "short"),
    view.labels.type,
    formatCents(view.row.amount),
  ]
    .join(" ")
    .toLowerCase();
  return needle.split(/\s+/).every((word) => haystack.includes(word.replace(/^[-−+]/, "")));
}

/**
 * Whether a row's your spend is in one of Home's category groups (`spendGroupOf`: a parent, or UNCATEGORIZED): the
 * one test Home's category lines, Other, No category and To sort all list by, so each opens exactly what it adds up.
 */
const inGroups = (counted: RowTotals, groups: ReadonlySet<string>, parentOf: Record<string, string>) =>
  counted.yourSpend !== 0 && groups.has(spendGroupOf(counted.categoryId, parentOf));
const NO_CATEGORY_GROUP: ReadonlySet<string> = new Set([UNCATEGORIZED]);

/** Rows newest first, filtered: every row, the half of a pair that's counted once included (a number's own list leaves it out: it adds nothing). Rows the bank removed never show. */
export function filterRows(tab: TabRead, filters: Filters): RowView[] {
  const { state } = tab;
  // What each row adds to Home's numbers, from the one definition the totals add up (`rowTotals`).
  const at = indexLedger(state.ledger);
  const parentOf = parentsOf(state);
  const groups = filters.groups ? new Set(filters.groups) : null;
  return tab.rows
    .filter((r) => !r.row.removed)
    .map((r) => rowView(tab, r))
    .filter((v) => {
      if (filters.view === "review" && !v.toReview) return false;
      if (filters.view === "split" && !isSplit(v.labels)) return false;
      if (filters.view === "left" && !(v.labels.type === "Payback" && (v.left ?? 0) > 0 && !v.labels.restIsIncome)) return false;
      if (filters.amount && !amountMatches(filters.amount, v.row.amount)) return false;
      if (filters.account && v.row.accountId !== filters.account) return false;
      if (filters.type && v.labels.type !== filters.type) return false;
      const counted = filters.counts || groups || filters.category === NO_CATEGORY || filters.view === "sort" ? rowTotals(state.ledger, v.row, at) : null;
      if (filters.counts && counted && addsTo(counted, filters.counts) === 0) return false;
      if (groups && counted && !inGroups(counted, groups, parentOf)) return false;
      // To sort: No category's payments that are yours to sort (the ones from before Tab stay as the bank labeled them).
      if (filters.view === "sort" && (!counted || v.asBankLabeled || !inGroups(counted, NO_CATEGORY_GROUP, parentOf))) return false;
      if (filters.category === NO_CATEGORY) {
        // No category is Home's and Insights' No category line: the same group, whenever the payment was.
        if (!counted || !inGroups(counted, NO_CATEGORY_GROUP, parentOf)) return false;
      } else if (filters.category && !(v.category && (v.category.id === filters.category || (!filters.own && v.category.parentId === filters.category)))) {
        return false;
      }
      // A place is a merchant's name as `nameKey` compares it: the key Insights' places are added up by (`byPlace`).
      if (filters.place && nameKey(v.row.name) !== filters.place) return false;
      if (filters.person && !peopleOn(state, v).includes(filters.person)) return false;
      if (filters.from && v.date < filters.from) return false;
      if (filters.to && v.date > filters.to) return false;
      return matches(state, v, filters.q);
    })
    .sort(orderOf(filters.sort));
}


/** What a set of rows adds up to, by each of Home's numbers: the ledger's totals for exactly those rows. */
function countedOf(tab: TabRead, rows: readonly RowView[]): Record<Counted, Cents> {
  const t = totals(tab.state.ledger, { tz: NEW_YORK, rows: new Set(rows.map((v) => v.row.id)) });
  return Object.fromEntries(COUNTED.map((c) => [c, countedIn(t, c)])) as Record<Counted, Cents>;
}

/**
 * Activity's list for the filters in `query`, worked out on the server over your whole history: the first `limit`
 * rows that match (or, given `after`, the `limit` after that place: the next page), how many match, their first and
 * last day, what they add up to, and each month's count and total. Only the rows drawn are sent.
 */
export function activityPage(tab: TabRead, query: string, limit: number, after: Place | null = null): ActivityPage {
  const filters = filtersFrom(new URLSearchParams(query));
  const all = filterRows(tab, filters);
  const order = orderOf(filters.sort);
  const start = after ? all.findIndex((v) => order(v, after) > 0) : 0;
  const rows = start < 0 ? [] : all.slice(start, start + Math.max(1, Math.min(limit, ACTIVITY_MOST)));
  const days = all.map((v) => v.date).sort();
  const last = rows.at(-1);
  return {
    query,
    ids: rows.map((v) => v.row.id),
    count: all.length,
    span: days.length > 0 ? { first: days[0] ?? "", last: days.at(-1) ?? "" } : null,
    listed: countedOf(tab, all),
    // By amount, the list isn't in months: it has none to head or jump to.
    months: filters.sort !== "date" ? [] : byMonth(all).map((m) => ({ month: m.month, count: m.rows.length, counted: countedOf(tab, m.rows) })),
    after: last ? placeOf(last) : null,
    // Named from your whole history, as Insights names it, never from the rows this page happens to hold.
    placeName: filters.place ? (placeNameOf(tab.state.ledger.rows, filters.place, NEW_YORK) ?? filters.place) : null,
  };
}

export { ACTIVITY_MOST, ACTIVITY_PAGE };
