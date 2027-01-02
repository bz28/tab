import "server-only";

import { effectiveLabels, indexLedger, NEW_YORK, openOn, ME, splitOrder, suggestSplits, type LocalDate, type RowId } from "@tab/ledger";

import { draftRows } from "@/lib/labels/drafts";
import { likelyCategories } from "@/lib/labels/likely";
import { chargeLines, purchasesFor } from "@/lib/labels/lists";
import { ruleLines, rowsAnsweredBy } from "@/lib/labels/rules";
import { sliceOf, sliceRows } from "@/lib/labels/slice";
import { pickRows } from "@/lib/labels/pair-check";
import type { TabState } from "@/lib/labels/state";
import type { TabRead } from "@/lib/server/labels/read";
import type { MoneyInLists, ScreenKey, TabView } from "@/lib/tab/screen";
import type { Place } from "@/lib/tab/views";

import { activityPage, ACTIVITY_PAGE } from "./activity";
import { homeView } from "./home";
import { insightsView } from "./insights";

/**
 * Each screen's view, worked out on the server from your whole state (`readTab`), so the browser gets only what the
 * screen shows (`TabView`): the rows on it and what their numbers read (a slice), To review's queue and drafts (every
 * screen counts them), and the screen's own numbers, by the ledger. Pure over the read: the same read and key always
 * give the same view.
 */

/** The rows every screen holds: To review's (its cards, counted everywhere) and every row a draft is on or names. */
function queueRows(tab: TabRead): Set<RowId> {
  return new Set([...tab.toReview, ...tab.drafts.flatMap((d) => draftRows(d.rowId, d.draft))]);
}

/** Every row with a share someone still owes on: what a money-in card's "Is Alex paying you back?" offers (`suggestPayback`). */
function owedRows(state: TabState): RowId[] {
  const ledger = state.ledger;
  const at = indexLedger(ledger);
  return ledger.rows.filter((r) => effectiveLabels(ledger, r).shares.some((s) => s.person !== ME && openOn(ledger, { rowId: r.id, person: s.person }, at) > 0)).map((r) => r.id);
}

/** How many payments (rows) sit in each category, a parent counting its children's (removed rows don't count). */
export function categoryUse(state: TabState): { own: Record<string, number>; total: Record<string, number> } {
  const own: Record<string, number> = {};
  const total: Record<string, number> = {};
  const parent = new Map(state.categories.map((c) => [c.id, c.parentId]));
  for (const row of state.ledger.rows) {
    if (row.removed) continue;
    const id = effectiveLabels(state.ledger, row).categoryId;
    if (!id) continue;
    own[id] = (own[id] ?? 0) + 1;
    total[id] = (total[id] ?? 0) + 1;
    // A parent's count includes the rows under it.
    const up = parent.get(id);
    if (up) total[up] = (total[up] ?? 0) + 1;
  }
  return { own, total };
}

/** The view a screen gets: `seeds` are the rows it shows, beyond To review's. */
function viewOf(tab: TabRead, key: ScreenKey, seeds: Iterable<RowId>, screen: Partial<Pick<TabView, "home" | "insights" | "activity" | "categoryUse" | "rules" | "ruleRows">>, also: RowId[] = []): TabView {
  const queue = queueRows(tab);
  const rows = sliceRows(tab.state, [...queue, ...seeds], pickRows(tab.state, tab.pendingPicks));
  const place = new Map(tab.state.ledger.rows.map((r, i) => [r.id, i]));
  return {
    key,
    state: sliceOf(tab.state, rows),
    rows: tab.rows.filter((r) => rows.has(r.row.id)),
    place: Object.fromEntries([...rows].flatMap((id) => (place.has(id) ? [[id, place.get(id) ?? 0]] : []))),
    anyRows: tab.rows.length > 0,
    toReview: tab.toReview,
    ties: tab.ties,
    pendingPicks: tab.pendingPicks,
    venmoHandles: tab.venmoHandles,
    owedToYou: tab.owedToYou,
    // Over your whole history (who you split with before, here and anywhere), for every card that can be on screen.
    suggestions: suggestSplits(tab.state.ledger, [...new Set([...queue, ...also])], NEW_YORK, tab.toReview),
    splitOrder: splitOrder(tab.state.ledger, NEW_YORK),
    likely: likelyCategories(tab.state, rows),
    drafts: tab.drafts,
    home: screen.home ?? null,
    insights: screen.insights ?? null,
    activity: screen.activity ?? null,
    categoryUse: screen.categoryUse ?? null,
    rules: screen.rules ?? null,
    ruleRows: screen.ruleRows ?? null,
  };
}

/** What `key`'s screen shows, from your whole state. `today` is New York's, read once by the caller. */
export function screenOf(tab: TabRead, key: ScreenKey, today: LocalDate): TabView {
  switch (key.screen) {
    case "home":
      return viewOf(tab, key, [], { home: homeView(tab, key.period, today) });
    case "activity": {
      const activity = activityPage(tab, key.query, key.rows);
      return viewOf(tab, key, [...activity.ids, ...(key.beside ? [key.beside] : [])], { activity });
    }
    case "insights":
      // Numbers only: no payments come with it (each number opens Activity for its own).
      // With how many payments each category holds, for its page's Rename, Color, Merge and Archive (the Categories sheet).
      return viewOf(tab, key, [], { insights: insightsView(tab, key.period, key.category, today), categoryUse: categoryUse(tab.state) });
    case "row":
      return viewOf(tab, key, [key.rowId], {});
    case "review": {
      // The card asked for, even once it's left the queue, and every share someone owes on (a money-in card offers them).
      const asked = key.row ? [key.row] : [];
      return viewOf(tab, key, [...asked, ...owedRows(tab.state)], {}, asked);
    }
    case "categories":
      return viewOf(tab, key, [], { categoryUse: categoryUse(tab.state) });
    case "rules":
      return viewOf(tab, key, [], { rules: ruleLines(tab.state) });
    case "rule": {
      const ruleRows = rowsAnsweredBy(tab.state, key.id);
      return viewOf(tab, key, ruleRows, { rules: ruleLines(tab.state), ruleRows });
    }
    case "shell":
      return viewOf(tab, key, [], {});
  }
}

/**
 * Activity's next page for its filters: the rows after `after`, and the slice their numbers read. Only those rows;
 * To review's queue and the rest come with the screen, not with each page.
 */
export function activityMore(tab: TabRead, query: string, after: Place): Pick<TabView, "state" | "rows" | "place" | "likely"> & { page: TabView["activity"] } {
  const page = activityPage(tab, query, ACTIVITY_PAGE, after);
  const rows = sliceRows(tab.state, page.ids, pickRows(tab.state, tab.pendingPicks));
  const place = new Map(tab.state.ledger.rows.map((r, i) => [r.id, i]));
  return {
    page,
    state: sliceOf(tab.state, rows),
    rows: tab.rows.filter((r) => rows.has(r.row.id)),
    place: Object.fromEntries([...rows].flatMap((id) => (place.has(id) ? [[id, place.get(id) ?? 0]] : []))),
    // Every row a view holds carries its likely categories, whichever read brought it.
    likely: likelyCategories(tab.state, rows),
  };
}

/** The lists a money-in card picks from, as saved, over your whole history: read when one is on screen. */
export function moneyInLists(state: TabState): MoneyInLists {
  return { purchases: purchasesFor(state), charges: chargeLines(state) };
}
