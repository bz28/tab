/**
 * What one screen gets from the server: the rows it shows and what their
 * numbers read (a slice of your state, `lib/labels/slice.ts`), To review's
 * queue and drafts (every screen counts them), and the screen's own numbers,
 * worked out on the server by the ledger from your whole history. Never your
 * whole history: what a screen gets grows with what it shows, not with how
 * many payments you have.
 *
 * Which screen is a `ScreenKey`: the page sends its key with its first read,
 * and the store reads the same key again after a change, so a change refreshes
 * only what's on screen.
 */
import type { Cents, CategoryId, Counted, PersonId, RowId, SplitSuggestion } from "@tab/ledger";

import type { DraftView } from "@/lib/labels/drafts";
import type { Charge, Purchase } from "@/lib/labels/lists";
import type { RuleLine } from "@/lib/labels/rules";
import type { TabState } from "@/lib/labels/state";
import type { RowView as SavedRow } from "@/lib/server/labels/read";
import type { HistoryEntry } from "@/lib/server/labels/write-path";

import type { HomeView } from "./home";
import type { InsightsView } from "./insights";
import type { Period } from "./period";
import type { Place } from "./views";

/** Which screen, with what it's showing: the one thing a read of it needs. */
export type ScreenKey =
  /** Only what every screen shows (Accounts, People, a person's page, a sheet opened as a page). */
  | { screen: "shell" }
  | { screen: "home"; period: Period }
  /** Insights for a month or a year, and the category opened (`c`), if one is. */
  | { screen: "insights"; period: Period; category: CategoryId | null }
  /** Activity's list: its filters (the address's query), how many rows it has drawn, and the row beside it on a laptop. */
  | { screen: "activity"; query: string; rows: number; beside: RowId | null }
  | { screen: "row"; rowId: RowId }
  /** To review, and the card the address asks for (`?row=`), which may have left the queue. */
  | { screen: "review"; row: RowId | null }
  | { screen: "categories" }
  /** Your payee rules (Accounts & settings › Rules). */
  | { screen: "rules" }
  /** One rule's page, with the payments it answers. */
  | { screen: "rule"; id: string };

/** Activity's list for its filters: the rows drawn so far, and what all of the matching rows add up to. */
export interface ActivityPage {
  /** The filters it's for (the address's query), so a reply for older filters is never shown. */
  query: string;
  /** The first rows that match, in the list's order (`orderOf`: newest first, or biggest first): as many as the list has drawn (each in the view's slice). */
  ids: RowId[];
  /** How many rows match in all. */
  count: number;
  /** The first and last day of every row that matches. */
  span: { first: string; last: string } | null;
  /** What every row that matches adds up to, by Home's numbers. */
  listed: Record<Counted, Cents>;
  /** Each month that has a match, newest first: how many rows, and what they add up to. None when sorted by amount (the list isn't in months). */
  months: { month: string; count: number; counted: Record<Counted, Cents> }[];
  /** Where the last row drawn sorts: the next page starts after it. */
  after: Place | null;
  /** With a place filter: its name as its newest payment of all time writes it (`placeNameOf` over your whole history), the same name Insights shows. */
  placeName: string | null;
}

export interface TabView {
  /** The screen this read is for. */
  key: ScreenKey;
  /** Your state, with only the rows this screen shows and what their numbers read (`sliceOf`). */
  state: TabState;
  /** Those rows as the screens show them; each row's place in your history is `place`. */
  rows: SavedRow[];
  /** Each row's place in your history's one order (the ledger's "oldest first"): slices read apart are put together by it. */
  place: Record<RowId, number>;
  /** You have at least one row (connected, and the bank has sent something). */
  anyRows: boolean;
  /** Every row To review holds. */
  toReview: RowId[];
  /** A row from your start date on with more than one possible match for the same money: row → its matches. */
  ties: Record<RowId, RowId[]>;
  /** A posted row → the dropped pending rows it could have replaced (E4). */
  pendingPicks: Record<RowId, RowId[]>;
  /** Each friend's Venmo username you saved (person → username), for Remind. */
  venmoHandles: Record<string, string>;
  /** Today's balance, all time. */
  owedToYou: { total: Cents; byPerson: Record<string, Cents> };
  /** To review's split suggestion for each money-out card (the ledger's `suggestSplits`, over your whole history). */
  suggestions: Record<RowId, SplitSuggestion>;
  /** Your friends, most split with first, the same for every card (the ledger's `splitOrder`, over your whole history). */
  splitOrder: PersonId[];
  /** The categories each row it holds most likely is, for the top of the picker (`likelyCategories`, over your whole history). */
  likely: Record<RowId, CategoryId[]>;
  /** To review's drafts, with whether each still stands. Read only by To review and its counts: nothing that counts reads them. */
  drafts: DraftView[];
  /** Home's numbers for its period. */
  home: HomeView | null;
  /** Insights' numbers for its period. */
  insights: InsightsView | null;
  /** Activity's list. */
  activity: ActivityPage | null;
  /** Categories: how many rows each category holds (your rows, all time), on its own and with its subcategories'. */
  categoryUse: { own: Record<CategoryId, number>; total: Record<CategoryId, number> } | null;
  /** Rules, and a rule's page: your payee rules, each with how many payments it answers now (over your whole history). */
  rules: RuleLine[] | null;
  /** A rule's page: the payments it answers now, newest first (each in the view's slice). */
  ruleRows: RowId[] | null;
}

/** The long lists a money-in card picks from, as saved (`lib/labels/lists.ts`): read when one is on screen. */
export interface MoneyInLists {
  purchases: Purchase[];
  charges: Charge[];
}

/** A key in words, the same however it was built (keys sorted): two keys are the same screen when these match. */
export function keyText(key: ScreenKey): string {
  const sorted = (v: unknown): unknown =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v;
  return JSON.stringify(sorted(key));
}

/**
 * Whether a key is still the screen a page read (`page`): the same screen, and for all but Activity the same thing on
 * it. Activity's list changes its filters, rows drawn and the row beside it in the browser, so any Activity key is
 * Activity's page.
 */
export const onPage = (key: ScreenKey, page: ScreenKey) => (page.screen === "activity" ? key.screen === "activity" : sameScreen(key, page));

/** Whether two keys are the same screen showing the same thing. */
export const sameScreen = (a: ScreenKey, b: ScreenKey) => keyText(a) === keyText(b);

/** What a history list asks for: a row's (every version's), or the changes to your categories or your rules; the newest `limit`. */
export type HistoryAsk = { rowId?: string; about?: "categories" | "rules"; limit?: number };

/** A change as a history list shows it: with whether Undo would work on it now (the write path's answer, on the server). */
/** `on`: the row the change was made on, by name, when it isn't the row whose history this is (a purchase retyped, on its payment's history). `heldBack`: why Undo isn't offered on an entry still as it left it (`undoHeldBack`): what to do first. */
export type ShownEntry = HistoryEntry & { undoable: boolean; on?: string; heldBack?: string };

export interface ShownHistory {
  entries: ShownEntry[];
  /** The rows the entries' added-row versions name that are still here: where a row you added is now. */
  here: string[];
}
