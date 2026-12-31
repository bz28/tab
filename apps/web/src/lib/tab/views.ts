/**
 * What each screen shows about a row, worked out from what the server read
 * (`readTab`). Read-only: amounts, To review and "$X left" come from the
 * server, computed by the ledger; nothing here does money math.
 */
import {
  addsTo,
  COUNTED,
  indexLedger,
  ME,
  NEW_YORK,
  purchaseDate,
  rowTotals,
  spendGroupOf,
  type Account,
  type CategoryId,
  type Counted,
  type Row,
  type RowType,
} from "@tab/ledger";

import type { RowBadgeKind } from "@/components/row-badge";
import { canUndo as canUndoPatches } from "@/lib/labels/apply";
import { accountWords, type AddedRow, type Category, type Slot, type TabState } from "@/lib/labels/state";
import { bankWords } from "@/lib/labels/words";
import { formatCents } from "@/lib/money";
import type { RowView as SavedRow, TabView } from "@/lib/server/labels/read";
import type { HistoryEntry } from "@/lib/server/labels/write-path";

export interface RowView extends SavedRow {
  date: string;
  account: Account | undefined;
  category: Category | undefined;
  /** The bank's own category words, shown as its guess. */
  bankGuess: string | null;
  /** Before your start date and never reviewed by you (every edit of yours reviews it; pairing doesn't): shown grey, "as the bank labeled it", and never asked about. */
  asBankLabeled: boolean;
  /** A bank row that's the same money as `pairedWith`: listed (tagged "counted once"), and out of your totals. */
  hidden: boolean;
}

// ---------------------------------------------------------------- categories

/** Categories, opened from somewhere (`?back=` on its address): Home, the row or review card whose picker opened it, or Accounts. Only Tab's own paths, never another site. */
export function categoriesBack(path: string | undefined): { href: string; label: string } {
  if (path === "/") return { href: "/", label: "Home" };
  if (path && /^\/(activity|review)(\/[\w-]+)?$/.test(path)) return { href: path, label: "Back" };
  return { href: "/accounts", label: "Accounts" };
}

/** Categories' address, with the way back to `from`. */
export const categoriesHref = (from: string) => `/accounts/categories?back=${encodeURIComponent(from)}`;

/** Your categories in every list (merged ones are gone), by name, so a list reads the same wherever it is. */
export const activeCategories = (state: TabState) =>
  state.categories.filter((c) => !c.mergedInto).sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
export const findCategory = (state: TabState, id: CategoryId | null | undefined) =>
  id ? state.categories.find((c) => c.id === id) : undefined;
export const categoryName = (state: TabState, id: CategoryId | null | undefined) =>
  findCategory(state, id)?.name ?? "No category";
/** Each subcategory's parent: its your spend rolls into the parent on Home (`spendGroupOf`) and in the category filter. */
export const parentsOf = (state: TabState): Record<CategoryId, CategoryId> =>
  Object.fromEntries(state.categories.flatMap((c) => (c.parentId ? [[c.id, c.parentId]] : [])));


// ---------------------------------------------------------------- rows

/** The types that fit a row's direction: the write path's own list. */
export { typesFor } from "@/lib/labels/changes";

export const rowDate = (row: Row) => purchaseDate(row, NEW_YORK);

export function rowView(view: TabView, saved: SavedRow): RowView {
  const { state } = view;
  const row = saved.row;
  return {
    ...saved,
    date: rowDate(row),
    account: state.accounts.find((a) => a.id === row.accountId),
    category: findCategory(state, saved.labels.categoryId),
    bankGuess: row.bankCategory ? bankWords(row.bankCategory) : null,
    asBankLabeled: row.beforeTab && !saved.reviewed,
    hidden: row.id in state.pairs,
  };
}

export const rowById = (view: TabView, id: string): RowView | undefined => {
  const saved = view.rows.find((r) => r.row.id === id);
  return saved ? rowView(view, saved) : undefined;
};

/** The badges on a row in a list, most important first. */
export function badgesOf(view: RowView): RowBadgeKind[] {
  const badges: RowBadgeKind[] = [];
  const { labels, row } = view;
  if (row.pending) badges.push({ kind: "pending" });
  // The same money as another row (a pair): listed, so the list matches the bank, and out of every total.
  if (view.hidden) badges.push({ kind: "countedOnce" });
  if (labels.type === "Transfer") badges.push({ kind: "transfer" });
  if (labels.type === "Spending" || labels.type === "Refund") {
    const others = labels.shares.filter((s) => s.person !== ME).length;
    const mine = labels.shares.some((s) => s.person === ME);
    if (!mine) badges.push({ kind: "notMine" });
    else if (others > 0) badges.push({ kind: "split", people: others + 1 });
  }
  if (labels.type === "Payback" && view.left !== null) {
    if (view.left !== row.amount) badges.push({ kind: "payback" });
    if (view.left > 0 && !labels.restIsIncome) badges.push({ kind: "left", cents: view.left, currency: row.currency });
  }
  return badges;
}

// ---------------------------------------------------------------- filters

export type View = "all" | "transfers" | "left";
export const views: { value: View; label: string }[] = [
  { value: "all", label: "All" },
  { value: "transfers", label: "Transfers" },
  { value: "left", label: "Not linked" },
];

/** The category filter for payments with no category that you'd sort (Home's "need a category" nudge): rows as the bank labeled them never ask. */
export const NO_CATEGORY = "none";

export interface Filters {
  view: View;
  q: string;
  account: string | null;
  type: RowType | null;
  category: string | null;
  person: string | null;
  from: string | null;
  to: string | null;
  /** Only the rows that add to one of Home's numbers (the ledger's `addsTo`), so a number opens exactly what it adds up. */
  counts: Counted | null;
  /** Only rows whose your spend is in these of Home's category groups (`spendGroupOf`: a parent, or UNCATEGORIZED): Home's Other and No category. */
  groups: string[] | null;
}

export const noFilters: Filters = {
  view: "all",
  q: "",
  account: null,
  type: null,
  category: null,
  person: null,
  from: null,
  to: null,
  counts: null,
  groups: null,
};

const filterKeys = ["q", "account", "type", "category", "person", "from", "to"] as const;
const rowTypes: RowType[] = ["Spending", "Income", "Transfer", "Payback", "Refund"];
const isDay = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Filters from the address bar, so Back from a row lands on the same list. */
export function filtersFrom(params: URLSearchParams): Filters {
  const view = views.find((v) => v.value === params.get("view"))?.value ?? "all";
  const type = rowTypes.find((t) => t === params.get("type")) ?? null;
  return {
    view,
    q: params.get("q") ?? "",
    account: params.get("account"),
    type,
    category: params.get("category"),
    person: params.get("person"),
    from: isDay(params.get("from")),
    to: isDay(params.get("to")),
    counts: COUNTED.find((c) => c === params.get("counts")) ?? null,
    groups: params.get("groups")?.split(",").filter(Boolean) ?? null,
  };
}

export function filtersToQuery(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.view !== "all") params.set("view", filters.view);
  for (const key of filterKeys) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (filters.counts) params.set("counts", filters.counts);
  if (filters.groups?.length) params.set("groups", filters.groups.join(","));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * How many filters past the view are on, for the Filters button. The dates aren't counted: they're the list's
 * frame (a Home link always opens on its period), said in the header and on a chip of their own that takes them off.
 */
export const activeFilterCount = (f: Filters) => [f.account, f.type, f.category, f.person].filter(Boolean).length;

function involves(state: TabState, view: RowView, person: string): boolean {
  if (view.labels.shares.some((s) => s.person === person)) return true;
  return state.ledger.settlements.some(
    (s) =>
      "rowId" in s.share &&
      s.share.person === person &&
      ((s.kind === "link" && s.paymentRowId === view.row.id) || s.share.rowId === view.row.id),
  );
}

/** Everyone a row is about besides you: the people in its shares, and whose shares a payment pays back. */
function peopleOn(state: TabState, view: RowView): string[] {
  const ids = new Set(view.labels.shares.map((s) => s.person));
  for (const s of state.ledger.settlements) {
    if ("rowId" in s.share && ((s.kind === "link" && s.paymentRowId === view.row.id) || s.share.rowId === view.row.id)) ids.add(s.share.person);
  }
  ids.delete(ME);
  return [...ids].map((id) => state.ledger.people.find((p) => p.id === id)?.name ?? "");
}

function matches(state: TabState, view: RowView, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    view.row.name,
    // "alex" finds Los Tacos when Alex has a share of it, not only rows with Alex in the name.
    ...peopleOn(state, view),
    view.note ?? "",
    view.row.venmoNote ?? "",
    view.category?.name ?? "",
    // "cash" finds what you added and paid in cash.
    accountWords(view.account, view.row),
    view.labels.type,
    formatCents(view.row.amount),
  ]
    .join(" ")
    .toLowerCase();
  return needle.split(/\s+/).every((word) => haystack.includes(word.replace(/^[-−+]/, "")));
}

/** Rows newest first, filtered: every row, the half of a pair that's counted once included (a number's own list leaves it out: it adds nothing). Rows the bank removed never show. */
export function filterRows(tab: TabView, filters: Filters): RowView[] {
  const { state } = tab;
  // What each row adds to Home's numbers, from the one definition the totals add up (`rowTotals`).
  const at = indexLedger(state.ledger);
  const parentOf = parentsOf(state);
  const groups = filters.groups ? new Set(filters.groups) : null;
  return tab.rows
    .filter((r) => !r.row.removed)
    .map((r) => rowView(tab, r))
    .filter((v) => {
      if (filters.view === "transfers" && v.labels.type !== "Transfer") return false;
      if (filters.view === "left" && !(v.labels.type === "Payback" && (v.left ?? 0) > 0 && !v.labels.restIsIncome)) return false;
      if (filters.account && v.row.accountId !== filters.account) return false;
      if (filters.type && v.labels.type !== filters.type) return false;
      const counted = filters.counts || groups || filters.category === NO_CATEGORY ? rowTotals(state.ledger, v.row, at) : null;
      if (filters.counts && counted && addsTo(counted, filters.counts) === 0) return false;
      if (groups && counted && (counted.yourSpend === 0 || !groups.has(spendGroupOf(counted.categoryId, parentOf)))) return false;
      if (filters.category === NO_CATEGORY) {
        // Payments to sort: no category, not as the bank labeled them, and adding to your spend (as the nudge on Home counts them).
        if (v.category || v.asBankLabeled || counted?.yourSpend === 0) return false;
      } else if (filters.category && !(v.category && (v.category.id === filters.category || v.category.parentId === filters.category))) {
        return false;
      }
      if (filters.person && !involves(state, v, filters.person)) return false;
      if (filters.from && v.date < filters.from) return false;
      if (filters.to && v.date > filters.to) return false;
      return matches(state, v, filters.q);
    })
    .sort((a, b) =>
      a.date === b.date
        ? b.row.postedDate.localeCompare(a.row.postedDate) || a.row.name.localeCompare(b.row.name) || a.row.id.localeCompare(b.row.id)
        : b.date.localeCompare(a.date),
    );
}

/** Rows grouped by day, newest day first. */
export function byDay(rows: RowView[]): { date: string; rows: RowView[] }[] {
  const groups: { date: string; rows: RowView[] }[] = [];
  for (const view of rows) {
    const last = groups.at(-1);
    if (last && last.date === view.date) last.rows.push(view);
    else groups.push({ date: view.date, rows: [view] });
  }
  return groups;
}



const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
/** Your start date in a sentence: "Dec 1" ("before Dec 1, a week before you connected"). */
export const startWords = (day: string) => shortDay.format(new Date(`${day}T12:00:00Z`));
const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Mon, Dec 28" for a `YYYY-MM-DD` day. */
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T12:00:00Z`));

/** "Chase Sapphire ··4821", or just "Venmo". */
/** Where a row's money was: its account with its last four, or "Added by you · Cash" (`accountWords`). */
export const accountLabel = (view: Pick<RowView, "account" | "row">) => accountWords(view.account, view.row, true);

/** The person's name, or "You". */
export const personName = (state: TabState, id: string) =>
  id === ME ? "You" : (state.ledger.people.find((p) => p.id === id)?.name ?? "Someone");

// ---------------------------------------------------------------- history

/** Whether an entry can still be undone: whether the write path's `undoEntry` would do it, so the button shows only when Undo works. */
export const canUndo = (state: TabState, entry: HistoryEntry) => canUndoPatches(state, entry.patches);

/** What a row's screen says when it opens on a change just saved (`addedRowHref`): Add's and Edit's own words, with Undo. */
export const SAID = { added: "Added", edited: "Saved", undone: "Undone" } as const;
export type Said = keyof typeof SAID;
export const isSaid = (said: string | null): said is Said => said !== null && said in SAID;

/**
 * A row's screen, opened on a change to a row you added just saved: the entry (for Undo) and what to say, in its
 * address, since an edit's next version is a row of its own and its screen is a new one. `query` keeps the list's filters.
 */
export function addedRowHref(rowId: string, entryId: string, said: Said, query = ""): string {
  const params = new URLSearchParams(query);
  params.set("done", entryId);
  params.set("said", said);
  return `/activity/${encodeURIComponent(rowId)}?${params.toString()}`;
}

/** A row's address without its one-time notice (`done`, `said`): the list's filters it keeps, as a query. */
export function withoutNotice(params: URLSearchParams | { toString(): string }): string {
  const kept = new URLSearchParams(params.toString());
  kept.delete("done");
  kept.delete("said");
  return kept.toString();
}

/**
 * Where a row you added is now, from its history (every version's, `history(rowId)`): the version that's current
 * (an edit's next one, or the one an Undo brought back), and the newest entry, which moved it there; or `gone` when
 * none is (deleted, or its Add undone). Null for a row that was never yours to add.
 */
export function addedRowNow(view: TabView, entries: HistoryEntry[]): { rowId: string; entry: HistoryEntry } | { gone: HistoryEntry; name: string } | null {
  const patches = entries.flatMap((e) => e.patches.filter((p) => p.slot.k === "addedRow"));
  const newest = entries.at(-1);
  if (!newest || patches.length === 0) return null;
  const current = patches.find((p) => rowById(view, (p.slot as { rowId: string }).rowId));
  if (current) return { rowId: (current.slot as { rowId: string }).rowId, entry: newest };
  // What it was called, as you last entered it (the newest version a change held).
  const last = [...patches].reverse().flatMap((p) => [p.before, p.after]).find((v): v is AddedRow => typeof v === "object" && v !== null && "name" in v);
  return { gone: newest, name: last?.name ?? "Row" };
}

/**
 * The changes made after `gone` that stand in the way of undoing it, newest first, from every entry (`history()`),
 * undos included while they stand: one that changed a slot `gone` touched (Alex's Venmo, whose flag you answered
 * after a Delete), or that took away anything `gone` would put back pointing at (a person on its split, a payment
 * another way its cash came from, a category), whatever kind it is. Undo those, and `gone` can be undone.
 */
export function blockingEntries(all: HistoryEntry[], gone: HistoryEntry): HistoryEntry[] {
  const at = all.findIndex((e) => e.id === gone.id);
  const slots = new Set(gone.patches.map((p) => JSON.stringify(p.slot)));
  // Every id what `gone` took away points at: what putting it back needs to still be there.
  const needed = new Set<string>();
  const collect = (v: unknown): void => {
    if (typeof v === "string") needed.add(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  };
  // (A settlement names its payment another way in its slot, so slots count too.)
  gone.patches.forEach((p) => {
    if (p.before === undefined) return;
    collect(p.slot);
    collect(p.before);
  });
  const named = (slot: Slot) => [slot.k === "settlement" ? undefined : "id" in slot ? slot.id : "rowId" in slot ? slot.rowId : slot.name].filter((x): x is string => !!x);
  return all
    .slice(at + 1)
    .filter((e) => !isUndone(all, e.id))
    .filter((e) => e.patches.some((p) => slots.has(JSON.stringify(p.slot)) || (p.after === undefined && named(p.slot).some((id) => needed.has(id)))))
    .reverse();
}

/** Whether an entry's change was undone (and not redone): an undo of it stands that wasn't itself undone. */
export function isUndone(entries: HistoryEntry[], entryId: string): boolean {
  return entries.some((e) => e.undoes === entryId && !isUndone(entries, e.id));
}

/**
 * What a row's links section offers for money in: the Link sheet when it can
 * still pay shares back (`canPayBack`, and not paired); for the part not
 * linked yet ("$X left"), the same, or why not (the bank removed it, or it
 * can't take links now).
 */
export function linkOffer(view: Pick<RowView, "row" | "canPayBack" | "pairedWith">): { linkable: boolean; left: "link" | "removed" | "waiting" } {
  const { row } = view;
  const linkable = view.canPayBack && !view.pairedWith;
  return { linkable, left: row.removed ? "removed" : linkable ? "link" : "waiting" };
}
