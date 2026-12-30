import { purchaseDate, type TimeZone } from "./dates";
import { effectiveLabels, findRow, openOn } from "./ledger";
import { leftOnPayment, openSharesOf, type Pick } from "./links";
import { ME, type Cents, type Ledger, type LocalDate, type PersonId, type Row, type RowId, type ShareRef } from "./types";

/**
 * Who a row in To review is likely for, worked out from what you already
 * decided. Deterministic and explained: the same ledger always suggests the
 * same people, each pre-tick carries its reason, and nothing here is saved
 * (a suggestion becomes a split only when you press the button).
 */

/** You split a merchant with someone on at least this many other rows before Tab pre-ticks them there. */
export const PRETICK_TIMES = 2;

/** A merchant's name as the bank writes it, compared without case or extra spaces ("LILIA " is Lilia). */
export const sameName = (a: string, b: string) => normalize(a) === normalize(b);
const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

export interface SplitSuggestion {
  /** Pre-ticked: you split this same merchant with them on PRETICK_TIMES or more other rows, and how many. */
  ticked: { person: PersonId; times: number }[];
  /** Everyone but you: the ticked first, then by how many rows you split with them, then the latest of those, then as listed. */
  order: PersonId[];
}

/** One row you split, as the suggestions read it. */
interface Split {
  rowId: RowId;
  merchant: string;
  date: LocalDate;
  people: PersonId[];
}

/** Money out you split with someone (spending with a friend's share that isn't $0), not dropped by the bank. */
function splits(ledger: Ledger, tz: TimeZone): Split[] {
  return ledger.rows.flatMap((row) => {
    if (row.removed || row.amount >= 0) return [];
    const labels = effectiveLabels(ledger, row);
    if (labels.type !== "Spending") return [];
    const people = labels.shares.filter((s) => s.person !== ME && s.amount !== 0).map((s) => s.person);
    return people.length ? [{ rowId: row.id, merchant: normalize(row.name), date: purchaseDate(row, tz), people }] : [];
  });
}

/**
 * The suggestions for each money-out row asked about, from one pass over
 * your splits. A row never counts toward its own suggestion.
 */
export function suggestSplits(ledger: Ledger, rowIds: readonly RowId[], tz: TimeZone): Record<RowId, SplitSuggestion> {
  const all = splits(ledger, tz);
  const friends = ledger.people.filter((p) => p.id !== ME).map((p) => p.id);
  const out: Record<RowId, SplitSuggestion> = {};
  for (const rowId of rowIds) {
    const row = findRow(ledger, rowId);
    if (!row || row.amount >= 0) continue;
    const merchant = normalize(row.name);
    const others = all.filter((s) => s.rowId !== rowId);
    const stats = new Map<PersonId, { times: number; here: number; last: LocalDate }>(friends.map((p) => [p, { times: 0, here: 0, last: "" }]));
    for (const s of others) {
      for (const p of s.people) {
        const stat = stats.get(p);
        if (!stat) continue;
        stat.times += 1;
        if (s.merchant === merchant) stat.here += 1;
        if (s.date > stat.last) stat.last = s.date;
      }
    }
    const ticked = friends.flatMap((p) => {
      const here = stats.get(p)?.here ?? 0;
      return here >= PRETICK_TIMES ? [{ person: p, times: here }] : [];
    });
    ticked.sort((a, b) => b.times - a.times || friends.indexOf(a.person) - friends.indexOf(b.person));
    const isTicked = new Set(ticked.map((t) => t.person));
    const rank = (p: PersonId) => stats.get(p) ?? { times: 0, here: 0, last: "" };
    const rest = friends
      .filter((p) => !isTicked.has(p))
      .sort((a, b) => rank(b).times - rank(a).times || (rank(a).last === rank(b).last ? friends.indexOf(a) - friends.indexOf(b) : rank(a).last < rank(b).last ? 1 : -1));
    out[rowId] = { ticked, order: [...ticked.map((t) => t.person), ...rest] };
  }
  return out;
}

/** Whether a row looks like a split: someone is pre-ticked on it (Home's "N look like splits" uses this same rule). */
export const looksLikeSplit = (s: SplitSuggestion | undefined) => !!s && s.ticked.length > 0;

/**
 * Who sent money in: the one person whose name is exactly the row's name
 * (Venmo names the sender), ignoring case and extra spaces. No match, or two
 * people with that name, is null: Tab asks, it never guesses.
 */
export function senderOf(ledger: Ledger, row: Row): PersonId | null {
  if (row.amount <= 0) return null;
  const matches = ledger.people.filter((p) => p.id !== ME && sameName(p.name, row.name));
  return matches.length === 1 ? (matches[0]?.id ?? null) : null;
}

/** One share a payment could pay back, with what's still open on it (positive cents). */
export interface OpenShareRef {
  share: ShareRef;
  open: Cents;
}

export interface PaybackFill {
  /** The links to make: each ticked share in order, filled up to its open amount from what's left. */
  picks: (Pick & { amount: Cents })[];
  /** What's left of the payment after them ("Left over"). */
  leftOver: Cents;
}

/**
 * Fills ticked shares, in the order given, from `budget`: each gets what's
 * open on it or what's left, whichever is less. The picks never add up to
 * more than the budget (rule 4), and a share left with $0 gets no pick.
 */
export function fillShares(shares: readonly OpenShareRef[], ticked: (s: OpenShareRef) => boolean, budget: Cents): PaybackFill {
  let rest = Math.max(0, budget);
  const picks: PaybackFill["picks"] = [];
  for (const s of shares) {
    if (!ticked(s) || rest === 0) continue;
    const amount = Math.min(s.open, rest);
    if (amount <= 0) continue;
    picks.push({ share: s.share, amount });
    rest -= amount;
  }
  return { picks, leftOver: rest };
}

export interface PaybackSuggestion {
  /** Who it's from: the sender by exact name, or the person you chose; null when Tab can't tell. */
  person: PersonId | null;
  /** That person's open shares, oldest first. */
  shares: OpenShareRef[];
  /** The shares pre-ticked: oldest first, as far as the payment goes. */
  ticked: ShareRef[];
  /** What the payment has that isn't linked yet. */
  budget: Cents;
}

/**
 * What a money-in card asks: is this <person> paying you back, and for which
 * shares. Oldest first, up to the amount; `person` overrides the sender
 * (you picked who it's from).
 */
export function suggestPayback(ledger: Ledger, paymentRowId: RowId, tz: TimeZone, person?: PersonId): PaybackSuggestion | null {
  const row = findRow(ledger, paymentRowId);
  if (!row || row.amount <= 0 || row.removed) return null;
  const who = person ?? senderOf(ledger, row);
  const budget = leftOnPayment(ledger, paymentRowId);
  if (!who) return { person: null, shares: [], ticked: [], budget };
  const shares = openSharesOf(ledger, who, tz).map((share) => ({ share, open: openOn(ledger, share) }));
  const ticked = fillShares(shares, () => true, budget).picks.map((p) => p.share);
  return { person: who, shares, ticked, budget };
}
