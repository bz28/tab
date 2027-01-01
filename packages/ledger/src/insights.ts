import { purchaseDate, type TimeZone } from "./dates";
import { indexLedger } from "./ledger";
import { sum } from "./money";
import { nameKey } from "./suggest";
import { inRange, rowTotals, spendGroupOf, UNCATEGORIZED, type Range } from "./totals";
import type { CategoryId, Cents, Ledger, Row } from "./types";

/**
 * Insights: your spend over a range, broken down (by category, by month, by
 * place) and compared with another range. Every figure is `rowTotals`'
 * yourSpend, the one definition Home's your spend adds up, so a breakdown's
 * parts always add up to `totals(range).yourSpend` to the cent, and each part
 * is exactly the rows Activity lists for it (`counts=yourSpend` and the part's
 * filter). Nothing is stored; no budgets, no forecasts.
 */

/** One part of a breakdown: its key, the your spend of its rows, and how many rows add to it (≠ $0). */
export interface SpendPart {
  key: string;
  yourSpend: Cents;
  payments: number;
}

/**
 * Which part a row's your spend goes to, given the row and the category its
 * your spend counts in (null: none). Null leaves the row out: a breakdown of
 * one category's payments (its places, its months).
 */
export type SpendKey = (row: Row, categoryId: CategoryId | null) => string | null;

/** By the row's own category (a subcategory stays itself), or UNCATEGORIZED. */
export const byCategory: SpendKey = (_row, categoryId) => categoryId ?? UNCATEGORIZED;
/** By Home's category groups: a subcategory rolled into its parent (`spendGroupOf`), or UNCATEGORIZED. */
export const byCategoryGroup =
  (parentOf: Record<CategoryId, CategoryId>): SpendKey =>
  (_row, categoryId) =>
    spendGroupOf(categoryId, parentOf);
/** By place: the merchant's name as `nameKey` compares it ("LILIA " is Lilia). */
export const byPlace: SpendKey = (row) => nameKey(row.name);
/** By month of the purchase day in `tz` (`YYYY-MM`). */
export const byMonth =
  (tz: TimeZone): SpendKey =>
  (row) =>
    purchaseDate(row, tz).slice(0, 7);

/** `keyOf`, for only the rows whose category `keep` takes (one category's months, its places). */
export const within =
  (keep: (categoryId: CategoryId | null) => boolean, keyOf: SpendKey): SpendKey =>
  (row, categoryId) =>
    keep(categoryId) ? keyOf(row, categoryId) : null;

/**
 * Your spend over `range`, split by `keyOf`: every row that adds to your spend
 * (`rowTotals`, ≠ $0) goes to one part (or none, when its key is null), so the
 * parts add up to the range's your spend exactly (of the rows with a key), and
 * each part's payments are the rows behind it. Biggest first
 * (then by key, so the order never ties). A part can be below $0 (a refund
 * bigger than what was spent there).
 */
export function yourSpendBy(ledger: Ledger, range: Range, keyOf: SpendKey): SpendPart[] {
  const at = indexLedger(ledger);
  const parts = new Map<string, SpendPart>();
  for (const row of ledger.rows) {
    if (row.removed || !inRange(row, range)) continue;
    const t = rowTotals(ledger, row, at);
    if (t.yourSpend === 0) continue;
    const key = keyOf(row, t.categoryId);
    if (key === null) continue;
    const part = parts.get(key) ?? { key, yourSpend: 0, payments: 0 };
    part.yourSpend += t.yourSpend;
    part.payments += 1;
    parts.set(key, part);
  }
  return [...parts.values()].sort(biggestFirst);
}

const biggestFirst = (a: SpendPart, b: SpendPart) => b.yourSpend - a.yourSpend || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** A part this range and the range before: `change` is now − before (below $0: less than before). */
export interface SpendChange {
  key: string;
  now: Cents;
  before: Cents;
  change: Cents;
  /** Rows behind `now`. */
  payments: number;
  /** Rows behind `before`. */
  paymentsBefore: number;
}

/**
 * A place's name as its newest payment there writes it ("Blue Bottle Coffee", not March's "BLUE BOTTLE COFFEE"): the
 * latest purchase day among `rows` with that `nameKey`, the smallest id on a tie so any order of the same rows gives
 * the same name, trimmed. The one rule Insights' places and Activity's place filter name a place by. None when no
 * row (the bank removed none of) is there.
 */
export function placeNameOf(rows: readonly Row[], key: string, tz: TimeZone): string | null {
  let best: { row: Row; day: string } | null = null;
  for (const row of rows) {
    if (row.removed || nameKey(row.name) !== key) continue;
    const day = purchaseDate(row, tz);
    if (!best || day > best.day || (day === best.day && row.id < best.row.id)) best = { row, day };
  }
  return best ? best.row.name.trim() : null;
}

/** How much an amount moved from another: now − before (below $0: less). "December is $267.30 under your average." */
export const changeOf = (now: Cents, before: Cents): Cents => now - before;

/**
 * Two breakdowns side by side (this month's and last month's, by the same key):
 * every key in either, a key missing from one at $0 there. Sorted by now, then
 * before, biggest first, then by key. The nows add up to the first range's your
 * spend and the befores to the second's, as each breakdown does.
 */
export function compareSpend(now: readonly SpendPart[], before: readonly SpendPart[]): SpendChange[] {
  const rows = new Map<string, SpendChange>();
  const at = (key: string) => rows.get(key) ?? { key, now: 0, before: 0, change: 0, payments: 0, paymentsBefore: 0 };
  for (const p of now) rows.set(p.key, { ...at(p.key), now: p.yourSpend, payments: p.payments });
  for (const p of before) rows.set(p.key, { ...at(p.key), before: p.yourSpend, paymentsBefore: p.payments });
  return [...rows.values()]
    .map((r) => ({ ...r, change: changeOf(r.now, r.before) }))
    .sort((a, b) => b.now - a.now || b.before - a.before || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * The part that moved most the way the whole moved ("$718.81 less than
 * November. Most of it: Travel, $486.20 less"): the biggest change with the
 * whole's sign, and whether it's more than half of the whole's change
 * (`mostOf`). None when nothing changed.
 */
export function leadingChange(parts: readonly SpendChange[]): { part: SpendChange; mostOf: boolean } | null {
  const whole = sum(parts.map((p) => p.change));
  if (whole === 0) return null;
  const sign = whole < 0 ? -1 : 1;
  const same = parts.filter((p) => p.change * sign > 0).sort((a, b) => b.change * sign - a.change * sign || (a.key < b.key ? -1 : 1));
  const part = same[0];
  return part ? { part, mostOf: part.change * sign * 2 > whole * sign } : null;
}

/** `a / b` to the nearest whole number, halves away from zero, in integers only. `b` must be above 0. */
function divideRounded(a: number, b: number): number {
  const size = Math.abs(a);
  let q = Math.floor(size / b);
  if ((size - q * b) * 2 >= b) q += 1;
  return q === 0 ? 0 : a < 0 ? -q : q;
}

/** The average of some amounts, to the cent (halves away from zero): "about $4,114.07 a month". None for no amounts. */
export function averageCents(amounts: readonly Cents[]): Cents | null {
  return amounts.length === 0 ? null : divideRounded(sum(amounts), amounts.length);
}

/**
 * `part` as a percent of `whole`, in tenths (616 is 61.6%), to the
 * nearest tenth: "61.6% of your spend". None when the whole is $0 or less
 * (refunds outweighed the spend), where a percent means nothing.
 */
export function percentTenths(part: Cents, whole: Cents): number | null {
  return whole <= 0 ? null : divideRounded(part * 1000, whole);
}
