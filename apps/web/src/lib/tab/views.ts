/**
 * What each screen shows about a row, worked out from what the server read
 * (`readTab`). Read-only: amounts, To review and "$X left" come from the
 * server, computed by the ledger; nothing here does money math.
 */
import {
  COUNTED,
  effectiveLabels,
  findRow,
  ME,
  NEW_YORK,
  refPerson,
  purchaseDate,
  rememberedAs,
  sameName,
  type Cents,
  type CategoryId,
  type Counted,
  type Row,
  type RowType,
} from "@tab/ledger";

import type { RowBadgeKind } from "@/components/row-badge";
import { accountWords, type AddedRow, type Category, type TabAccount, type TabState } from "@/lib/labels/state";
import { bankWords, sameMoneyWords } from "@/lib/labels/words";
import { dayRange } from "@/lib/tab/period";
import { formatCents } from "@/lib/money";
import type { RowView as SavedRow } from "@/lib/server/labels/read";
import type { HistoryEntry } from "@/lib/server/labels/write-path";

export interface RowView extends SavedRow {
  date: string;
  account: TabAccount | undefined;
  category: Category | undefined;
  /** The bank's own category words, shown as its guess. */
  bankGuess: string | null;
  /** Before your start date and never reviewed by you (every edit of yours reviews it; pairing doesn't): shown grey, "as the bank labeled it", and never asked about. */
  asBankLabeled: boolean;
  /** A bank row that's the same money as `pairedWith`: listed (tagged with where it counts), and out of your totals. */
  hidden: boolean;
  /** Who the Venmo or Zelle name on it is, when you told Tab ("Sam P" is Sam Park): shown beside it, "Sam P → Sam Park". */
  knownAs: string | null;
  /** For a hidden row, the payment it's the same money as: its account, amount, and whether it counts (`sameMoneyWords`). */
  sameAs: { where: string; amount: number; counts: boolean; waiting: boolean } | null;
}

// ---------------------------------------------------------------- categories

/**
 * Categories, opened from somewhere (`?back=` on its address): the way back names where you came from (Home, Insights,
 * Activity, To review, People, Accounts) and keeps that screen's own query (the month it showed). Only Tab's own paths
 * (letters, digits and `-` in the path, a plain query), never another site.
 */
export function categoriesBack(path: string | undefined): { href: string; label: string } {
  const places: [RegExp, string][] = [
    [/^\/$/, "Home"],
    [/^\/insights$/, "Insights"],
    [/^\/activity$/, "Activity"],
    [/^\/(activity|review)(\/[\w-]+)?$/, "Back"],
    [/^\/people(\/[\w-]+)?$/, "People"],
  ];
  // A query as URLSearchParams writes it (`*` stays as it is: "SQ *BLUE BOTTLE"), never a `/` or `:` that could leave Tab.
  const [, pathPart = ""] = /^([^?]*)(\?[\w=&%.,+*-]*)?$/.exec(path ?? "") ?? [];
  const found = places.find(([re]) => re.test(pathPart));
  if (path && found) return { href: path, label: found[1] };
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
export { typesFor } from "@/lib/labels/retype";

export const rowDate = (row: Row) => purchaseDate(row, NEW_YORK);

/** What the screens read rows from: a screen's view, or the server's whole read. */
export type Rows = { state: TabState; rows: readonly SavedRow[] };

export function rowView(view: Pick<Rows, "state">, saved: SavedRow): RowView {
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
    knownAs: knownAs(state, row),
    sameAs: sameAsOf(state, row.id),
  };
}

/**
 * The person a row's Venmo or Zelle name is remembered as (`rememberedAs`, the one rule money in matches by), when
 * it isn't already their own name: "Sam P" → Sam Park, either way the money went. Nothing fuzzy, nothing guessed.
 */
export function knownAs(state: TabState, row: Row): string | null {
  if (!row.party) return null;
  const id = rememberedAs(state.ledger, row.party);
  const person = id ? state.ledger.people.find((p) => p.id === id) : undefined;
  return person && !sameName(person.name, row.party) ? person.name : null;
}

/** The payment a hidden row is the same money as, as `sameMoneyWords` says it; null for a row that isn't hidden. */
function sameAsOf(state: TabState, rowId: string): RowView["sameAs"] {
  const otherId = state.pairs[rowId];
  const other = otherId ? findRow(state.ledger, otherId) : undefined;
  if (!other) return null;
  const where = accountWords(state.accounts.find((a) => a.id === other.accountId), other) || other.name;
  // A side the bank dropped counts in no total (a kept pending pair waits for its posted row), whatever its type.
  const waiting = other.removed === true;
  return { where, amount: other.amount, counts: !waiting && effectiveLabels(state.ledger, other).type !== "Transfer", waiting };
}

export const rowById = (view: Rows, id: string): RowView | undefined => {
  const saved = view.rows.find((r) => r.row.id === id);
  return saved ? rowView(view, saved) : undefined;
};

/** The types whose rows have a category (they count in your spend or as income); a transfer or a payback has none. */
export const hasCategory = (type: RowType) => type === "Spending" || type === "Refund" || type === "Income";

/**
 * What a list says a row is, each thing once: its category, where its type has one ("No category" when it has none
 * yet), and its type, unless it's Spending (the usual) or the category already says it (Income filed under
 * Income). So "Bars", "Refund · Bars", "Income · Gifts", "Income", "Transfer", never "Income · Income". The one rule
 * every list reads (Activity's phone line and laptop column, Home's rows).
 */
export function kindOf(view: Pick<RowView, "labels" | "category">): { type: RowType | null; category: { name: string; color: Category["color"] | undefined } | null } {
  const { type } = view.labels;
  const category = hasCategory(type) ? { name: view.category?.name ?? "No category", color: view.category?.color } : null;
  const said = type === "Spending" || (category !== null && category.name.trim().toLowerCase() === type.toLowerCase());
  return { type: said ? null : type, category };
}

/**
 * The badges a list row shows: `badgesOf`, less what its own words already say. Its line (or the laptop's columns)
 * names the type (`kindOf`), so no "transfer" or "payback" badge repeats it; where it names who it's split with
 * (Activity), no "split" badge either.
 */
export function listBadges(view: RowView, { people }: { people: boolean }): RowBadgeKind[] {
  return badgesOf(view).filter((b) => b.kind !== "transfer" && b.kind !== "payback" && !(people && b.kind === "split"));
}

/** Someone else has a share of it (it's paid for others, in part or all): the Split status. */
export const isSplit = (labels: RowView["labels"]) => (labels.type === "Spending" || labels.type === "Refund") && labels.shares.some((s) => s.person !== ME);

/** The badges on a row in a list, most important first. */
export function badgesOf(view: RowView): RowBadgeKind[] {
  const badges: RowBadgeKind[] = [];
  const { labels, row } = view;
  if (row.pending) badges.push({ kind: "pending" });
  // The same money as another row (a pair): listed, so the list matches the bank, and out of every total.
  if (view.hidden) badges.push({ kind: "sameMoney", text: view.sameAs ? sameMoneyWords(view.sameAs).short : "same money" });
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

/**
 * What state the rows are in (Activity's quick chips, and Status in Filters: one choice, two places). To review:
 * waiting for you in To review. Split: someone else has a share of it (it's paid for others). Not linked: money in
 * with part of it not linked to anyone's share yet ("$X left"). To sort: payments in No category that are yours to
 * sort, so not the ones from before Tab, as the bank labeled them (Home's "To sort" nudge). Transfers are a type
 * (Filters' Type).
 */
export type View = "all" | "review" | "split" | "left" | "sort";
export const views: { value: View; label: string }[] = [
  { value: "all", label: "All" },
  { value: "review", label: "To review" },
  { value: "split", label: "Split" },
  { value: "left", label: "Not linked" },
  { value: "sort", label: "To sort" },
];

/** How the list is ordered: by date (newest first, in months and days), or by amount, biggest first, only when you pick it. */
export type Sort = "date" | "amount";
export const sorts: { value: Sort; label: string }[] = [
  { value: "date", label: "Newest first" },
  { value: "amount", label: "Biggest first" },
];

/** An amount to match, in whole cents, either way the money went: at least it ($50.00 or more), or exactly it. */
export interface AmountFilter {
  is: "atLeast" | "exactly";
  cents: Cents;
}
export const amountWords = (a: AmountFilter) => `${a.is === "atLeast" ? "At least" : "Exactly"} ${formatCents(a.cents)}`;
/** Whether a row's amount (out or in) matches. */
export const amountMatches = (a: AmountFilter, amount: Cents) => (a.is === "atLeast" ? Math.abs(amount) >= a.cents : Math.abs(amount) === a.cents);

/**
 * The category filter for No category: every payment whose your spend has no category (`spendGroupOf` is
 * UNCATEGORIZED), as the bank labeled ones from before Tab too, so it lists exactly what Home's and Insights' No
 * category line adds up. The ones yours to sort are the To sort view.
 */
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
  /** With `category`: only the payments filed under the category itself, not under one of its subcategories (Insights' "Food & drink itself"). */
  own: boolean;
  /** Only payments at this place: a merchant's name as `nameKey` compares it (Insights' top places). */
  place: string | null;
  amount: AmountFilter | null;
  sort: Sort;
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
  own: false,
  place: null,
  amount: null,
  sort: "date",
};

const filterKeys = ["q", "account", "type", "category", "person", "from", "to"] as const;
const rowTypes: RowType[] = ["Spending", "Income", "Transfer", "Payback", "Refund"];
/** Whole cents in the address ("5000"): any amount `parseCents` takes (a safe integer), so what the sheet accepts, the address keeps. */
const isCents = (v: string | null) => (v && /^\d+$/.test(v) && Number.isSafeInteger(Number(v)) ? Number(v) : null);

/** Filters from the address bar, so Back from a row lands on the same list. */
export function filtersFrom(params: URLSearchParams): Filters {
  const view = views.find((v) => v.value === params.get("view"))?.value ?? "all";
  const type = rowTypes.find((t) => t === params.get("type")) ?? null;
  // Home's reader: real days only, the earlier first.
  const days = dayRange(params.get("from"), params.get("to"));
  const exactly = isCents(params.get("exactly"));
  const atLeast = isCents(params.get("atLeast"));
  return {
    view,
    q: params.get("q") ?? "",
    account: params.get("account"),
    type,
    category: params.get("category"),
    person: params.get("person"),
    from: days.from,
    to: days.to,
    counts: COUNTED.find((c) => c === params.get("counts")) ?? null,
    groups: params.get("groups")?.split(",").filter(Boolean) ?? null,
    own: params.get("own") === "1",
    place: params.get("place") || null,
    amount: exactly !== null ? { is: "exactly", cents: exactly } : atLeast !== null ? { is: "atLeast", cents: atLeast } : null,
    sort: sorts.find((x) => x.value === params.get("sort"))?.value ?? "date",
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
  if (filters.own && filters.category) params.set("own", "1");
  if (filters.place) params.set("place", filters.place);
  if (filters.amount) params.set(filters.amount.is, String(filters.amount.cents));
  if (filters.sort !== "date") params.set("sort", filters.sort);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Rows Activity draws at a time: the first page arrives with the screen, the next as you near its end. */
export const ACTIVITY_PAGE = 150;
/** The most rows one read of Activity draws (a jump to a month far down asks for that many). */
export const ACTIVITY_MOST = 5_000;

/** Activity's filters in a page's search params, as the one query string the list is read for (`filtersToQuery`). */
export function activityQuery(params: Record<string, string | string[] | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (typeof value === "string") search.set(key, value);
  return filtersToQuery(filtersFrom(search));
}

/**
 * How many filters past the view are on, for the Filters button. The dates aren't counted: they're the list's
 * frame (a Home link always opens on its period), said in the header and on a chip of their own that takes them off.
 */
export const activeFilterCount = (f: Filters) => [f.account, f.type, f.category, f.person, f.amount].filter(Boolean).length;

/** Everyone a row is about besides you, in the order they're on it: the people in its shares, and whose shares a payment pays back. */
export function peopleOn(state: TabState, view: Pick<RowView, "row" | "labels">): string[] {
  const ids = new Set(view.labels.shares.map((s) => s.person));
  for (const s of state.ledger.settlements) {
    // A payment pays back whoever's share it's linked to, a starting balance's person too (`refPerson`).
    const paysBack = s.kind === "link" && s.paymentRowId === view.row.id;
    const person = paysBack ? refPerson(state.ledger, s.share) : "rowId" in s.share && s.share.rowId === view.row.id ? s.share.person : undefined;
    if (person) ids.add(person);
  }
  ids.delete(ME);
  return [...ids];
}

/** A person as a list names them: their first name ("Alex"), or their whole name when someone else has that first name too. */
export function shortName(state: TabState, id: string): string {
  const name = state.ledger.people.find((p) => p.id === id)?.name ?? "Someone";
  const first = name.split(" ")[0] ?? name;
  const twin = state.ledger.people.some((p) => p.id !== id && (p.name.split(" ")[0] ?? p.name).toLowerCase() === first.toLowerCase());
  return twin ? name : first;
}

/** Where a row sorts in Activity's list: what its one order reads. Kept for a picked row, which may since have gone. */
export interface Place {
  date: string;
  row: Pick<Row, "id" | "postedDate" | "name" | "amount">;
}
export const placeOf = (view: Place): Place => ({ date: view.date, row: { id: view.row.id, postedDate: view.row.postedDate, name: view.row.name, amount: view.row.amount } });

/** The list's order by date: newest day first, then latest posted, then by name, then id (so it never ties). */
export function newestFirst(a: Place, b: Place): number {
  return a.date === b.date
    ? b.row.postedDate.localeCompare(a.row.postedDate) || a.row.name.localeCompare(b.row.name) || a.row.id.localeCompare(b.row.id)
    : b.date.localeCompare(a.date);
}

/** The list's order by amount: the biggest first, whichever way the money went, then by date (so it never ties). */
export function biggestFirst(a: Place, b: Place): number {
  return Math.abs(b.row.amount) - Math.abs(a.row.amount) || newestFirst(a, b);
}

/** The one order a list is in, for its sort: what the server sorts and pages by, and what J and K step through. */
export const orderOf = (sort: Sort) => (sort === "amount" ? biggestFirst : newestFirst);

/**
 * J or K from `picked` in `list` (the rows shown, newest first): the index of the row one on, or -1 when there's
 * none (past either end, an empty list). A picked row that's left the list (an edit took it out, or it's gone: a
 * row you added and deleted) is placed where it would sort, from the list as it is now and the place kept when it
 * was picked, so J is the row after that place and K the row before. Nothing picked: J is the first row.
 */
export function stepFrom(list: RowView[], picked: Place | undefined, key: "j" | "k", order: (a: Place, b: Place) => number = newestFirst): number {
  const at = picked ? list.findIndex((v) => v.row.id === picked.row.id) : -1;
  if (at >= 0) return key === "j" ? (at + 1 < list.length ? at + 1 : -1) : at - 1;
  if (!picked) return key === "j" && list.length > 0 ? 0 : -1;
  // Where it was: the rows that sort before it are above its place.
  const gap = list.filter((v) => order(v, picked) < 0).length;
  const next = key === "j" ? gap : gap - 1;
  return next >= 0 && next < list.length ? next : -1;
}

/** Rows grouped by month (`YYYY-MM`), newest month first, as the list gives them. */
export function byMonth(rows: RowView[]): { month: string; rows: RowView[] }[] {
  const groups: { month: string; rows: RowView[] }[] = [];
  for (const view of rows) {
    const month = view.date.slice(0, 7);
    const last = groups.at(-1);
    if (last && last.month === month) last.rows.push(view);
    else groups.push({ month, rows: [view] });
  }
  return groups;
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



/** Where a row's money was: its account with its last four ("Chase Sapphire ··4821", "Venmo"), or "Added by you · Cash" (`accountWords`). */
export const accountLabel = (view: Pick<RowView, "account" | "row">) => accountWords(view.account, view.row, "withMask");

/** Where a row's money was, as every list says it: its bank and last four ("Chase ··4821"), "Venmo", or "Added by you · Cash" (`accountWords`). */
export const shortAccountLabel = (view: Pick<RowView, "account" | "row">) => accountWords(view.account, view.row, "short");

/**
 * A name as a person would write it, where the bank shouts: "MORGAN DIAZ" → "Morgan Diaz", "VENMO PAYMENT" → "Venmo
 * Payment". A name with any lowercase letter is left exactly as it is (its capitals are on purpose: "BofA", "IKEA
 * Brooklyn"). For reading only: the row itself is never changed (rule 1).
 */
export function displayName(name: string): string {
  if (/\p{Ll}/u.test(name) || !/\p{Lu}{2}/u.test(name)) return name;
  // Each word's first letter, after a space, a dash, a slash, "&", ".", "(", a card reader's "*" or "#". After an
  // apostrophe only in a name's own prefix, O', D' or L' before a word (O'Brien, D'Angelo, L'Occitane): one short
  // list, never a guess, so a possessive or a contraction keeps its case (Joe's, I'll, We're, Dunkin').
  return name
    .toLowerCase()
    .replace(/(^|[\s\-/&.(*#])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/(^|[\s\-/&.(*#])([ODL]['’])(\p{Ll})(?=\p{Ll})/gu, (_, edge: string, prefix: string, letter: string) => edge + prefix + letter.toUpperCase());
}

/** The person's name, or "You". */
export const personName = (state: TabState, id: string) =>
  id === ME ? "You" : (state.ledger.people.find((p) => p.id === id)?.name ?? "Someone");

// ---------------------------------------------------------------- history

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
 * Where a row's screen goes back to: To review, when it was opened from a card there ("More options for this
 * payment": `?back=/review…`), labeled "To review"; else Activity, with the list's filters. Only To review's own
 * address is followed, never another site or screen.
 */
export function rowBack(listQuery: string): { href: string; label: string } {
  const params = new URLSearchParams(listQuery);
  const back = params.get("back");
  if (back && /^\/review(\?row=[\w-]+)?$/.test(back)) return { href: back, label: "To review" };
  params.delete("back");
  const rest = params.toString();
  return { href: `/activity${rest ? `?${rest}` : ""}`, label: "Activity" };
}

/**
 * Where a row you added is now, from its history (every version's, `history(rowId)`): the version that's current
 * (an edit's next one, or the one an Undo brought back), and the newest entry, which moved it there; or `gone` when
 * none is (deleted, or its Add undone). Null for a row that was never yours to add.
 */
export function addedRowNow(here: (rowId: string) => boolean, entries: HistoryEntry[]): { rowId: string; entry: HistoryEntry } | { gone: HistoryEntry; last: AddedRow | null } | null {
  const patches = entries.flatMap((e) => e.patches.filter((p) => p.slot.k === "addedRow"));
  const newest = entries.at(-1);
  if (!newest || patches.length === 0) return null;
  const current = patches.find((p) => here((p.slot as { rowId: string }).rowId));
  if (current) return { rowId: (current.slot as { rowId: string }).rowId, entry: newest };
  // What it was called, as you last entered it (the newest version a change held).
  const last = [...patches].reverse().flatMap((p) => [p.before, p.after]).find((v): v is AddedRow => typeof v === "object" && v !== null && "name" in v);
  return { gone: newest, last: last ?? null };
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
