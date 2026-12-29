/**
 * What each screen shows about a row, worked out from the state. Read-only:
 * every amount comes from the ledger functions; nothing here does money math.
 */
import type { RowBadgeKind } from "@/components/row-badge";
import { formatCents } from "@/lib/money";

import { effectiveLabels, findRow, leftOnPayment, ME, type Account, type Labels, type RowId, type RowType } from "@tab/ledger";
import { findCategory, isBeforeTab, rowDate, type Category, type SourceRow, type TabState } from "./state";

export interface RowView {
  row: SourceRow;
  labels: Labels;
  /** You (or a rule) labeled it; otherwise it's as the bank sent it, its category the bank's guess. */
  labeled: boolean;
  date: string;
  account: Account | undefined;
  category: Category | undefined;
  /** The bank's own category words, shown as its guess. */
  bankGuess: string | null;
  /** Before you connected and never touched: shown grey, "as the bank labeled it". */
  asBankLabeled: boolean;
  beforeTab: boolean;
  toReview: boolean;
  /** A bank row that's the same money as `pairedWith`: kept, but out of your totals and the main list. */
  hidden: boolean;
  /** The other row of its pair, either side. */
  pairedWith: RowId | undefined;
  /** More than one row could be its match; you pick. */
  tie: RowId[] | undefined;
  /** For money in still sorting: the part linked to no share. */
  left: number;
  note: string | undefined;
}

export function rowView(state: TabState, row: SourceRow): RowView {
  const labels = effectiveLabels(state.ledger, row);
  const beforeTab = isBeforeTab(state, row);
  const reviewed = Boolean(state.reviewed[row.id]);
  const hidden = row.id in state.pairs;
  const pairedFrom = Object.keys(state.pairs).find((id) => state.pairs[id] === row.id);
  const pairedWith = state.pairs[row.id] ?? pairedFrom;
  const left = labels.type === "Payback" && !labels.restIsIncome ? leftOnPayment(state.ledger, row.id) : 0;
  return {
    row,
    labels,
    labeled: row.id in state.ledger.labels,
    date: rowDate(row),
    account: state.accounts.find((a) => a.id === row.accountId),
    category: findCategory(state, labels.categoryId),
    bankGuess: row.bankCategory ?? (row.bankCategoryId ? (findCategory(state, row.bankCategoryId)?.name ?? null) : null),
    asBankLabeled: beforeTab && !reviewed,
    beforeTab,
    // Paired transfers skip To review, and so do rows from before Tab.
    // An open tie stays in To review until you pick, whatever else you changed.
    toReview:
      !row.removed &&
      !beforeTab &&
      !hidden &&
      (Boolean(state.ties[row.id]) || (!reviewed && !(pairedFrom && labels.type === "Transfer"))),
    hidden,
    pairedWith,
    tie: state.ties[row.id],
    left,
    note: state.notes[row.id],
  };
}

/** The badges on a row in a list, most important first. */
export function badgesOf(view: RowView, { showJustMe = false } = {}): RowBadgeKind[] {
  const badges: RowBadgeKind[] = [];
  const { labels, row } = view;
  if (row.pending) badges.push({ kind: "pending" });
  if (labels.type === "Transfer") badges.push({ kind: "transfer" });
  if (labels.type === "Spending" || labels.type === "Refund") {
    const others = labels.shares.filter((s) => s.person !== ME).length;
    const mine = labels.shares.some((s) => s.person === ME);
    if (!mine) badges.push({ kind: "notMine" });
    else if (others > 0) badges.push({ kind: "split", people: others + 1 });
    else if (showJustMe) badges.push({ kind: "justMe" });
  }
  if (labels.type === "Payback") {
    if (view.left !== row.amount) badges.push({ kind: "payback" });
    if (view.left > 0) badges.push({ kind: "left", cents: view.left, currency: row.currency });
  }
  return badges;
}

export type View = "all" | "review" | "transfers" | "left";
export const views: { value: View; label: string }[] = [
  { value: "all", label: "All" },
  { value: "review", label: "To review" },
  { value: "transfers", label: "Transfers" },
  { value: "left", label: "$X left" },
];

export interface Filters {
  view: View;
  q: string;
  account: string | null;
  type: RowType | null;
  category: string | null;
  person: string | null;
  from: string | null;
  to: string | null;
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
  };
}

export function filtersToQuery(filters: Filters): string {
  const params = new URLSearchParams();
  if (filters.view !== "all") params.set("view", filters.view);
  for (const key of filterKeys) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** How many filters past the view are on (for the Filters button). */
export const activeFilterCount = (f: Filters) =>
  [f.account, f.type, f.category, f.person, f.from ?? f.to].filter(Boolean).length;

function involves(state: TabState, view: RowView, person: string): boolean {
  if (view.labels.shares.some((s) => s.person === person)) return true;
  return state.ledger.settlements.some(
    (s) =>
      "rowId" in s.share &&
      s.share.person === person &&
      ((s.kind === "link" && s.paymentRowId === view.row.id) || s.share.rowId === view.row.id),
  );
}

function inCategory(state: TabState, view: RowView, id: string): boolean {
  const category = view.category;
  return Boolean(category && (category.id === id || category.parentId === id));
}

function matches(state: TabState, view: RowView, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    view.row.name,
    view.note ?? "",
    view.category?.name ?? "",
    view.account?.name ?? "",
    view.labels.type,
    formatCents(view.row.amount),
  ]
    .join(" ")
    .toLowerCase();
  return needle.split(/\s+/).every((word) => haystack.includes(word.replace(/^[-−+]/, "")));
}

/** Rows newest first, filtered. Rows the bank removed never show. */
export function filterRows(state: TabState, filters: Filters): RowView[] {
  return state.ledger.rows
    .filter((row) => !row.removed)
    .map((row) => rowView(state, row))
    .filter((v) => {
      if (filters.view === "all" && v.hidden) return false;
      if (filters.view === "review" && !v.toReview) return false;
      if (filters.view === "transfers" && v.labels.type !== "Transfer") return false;
      if (filters.view === "left" && v.left <= 0) return false;
      if (filters.account && v.row.accountId !== filters.account) return false;
      if (filters.type && v.labels.type !== filters.type) return false;
      if (filters.category && !inCategory(state, v, filters.category)) return false;
      if (filters.person && !involves(state, v, filters.person)) return false;
      if (filters.from && v.date < filters.from) return false;
      if (filters.to && v.date > filters.to) return false;
      return matches(state, v, filters.q);
    })
    .sort((a, b) => (a.date === b.date ? b.row.postedDate.localeCompare(a.row.postedDate) || a.row.id.localeCompare(b.row.id) : b.date.localeCompare(a.date)));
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

export const toReviewCount = (state: TabState) =>
  state.ledger.rows.filter((row) => !row.removed && rowView(state, row).toReview).length;

const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
/** "Mon, Dec 28" for a `YYYY-MM-DD` day. */
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T12:00:00Z`));

/** "Chase Sapphire ··4821", or just "Venmo". */
export const accountLabel = (account: Account | undefined) =>
  account ? (account.mask ? `${account.name} ··${account.mask}` : account.name) : "Unknown account";

export const rowById = (state: TabState, id: string) => findRow(state.ledger, id) as SourceRow | undefined;
