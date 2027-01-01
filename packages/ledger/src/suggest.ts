import { purchaseDate, type TimeZone } from "./dates";
import { effectiveLabels, indexLedger, owedOn, type LedgerIndex } from "./ledger";
import { leftOnPayment, openSharesOf, type Pick } from "./links";
import { ME, type Cents, type Ledger, type LocalDate, type PersonId, type Row, type RowId, type ShareRef } from "./types";

/**
 * Who a row in To review is likely for, worked out from what you already
 * decided. Deterministic and explained: the same ledger always suggests the
 * same people, each pre-tick carries its reason, and nothing here is saved
 * (a suggestion becomes a split only when you press the button).
 */

/**
 * You split a merchant with someone on at least this many other rows, and on more than half of your other rows
 * there, before Tab pre-ticks them there.
 */
export const PRETICK_TIMES = 2;

/** A merchant's name as the bank writes it, compared without case or extra spaces ("LILIA " is Lilia). */
export const sameName = (a: string, b: string) => normalize(a) === normalize(b);
const normalize = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
/** A name as `sameName` compares it: one key per name, case and extra spaces aside ("SAM  P" is "sam p"). */
export const nameKey = normalize;

export interface SplitSuggestion {
  /**
   * Pre-ticked: you split this same merchant with them on PRETICK_TIMES or more other rows (`times`), and that's more
   * than half of your other rows there you've answered (`of`): a place you mostly go alone isn't a split.
   */
  ticked: { person: PersonId; times: number; of: number }[];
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

/** Money out you spent (Spending), not dropped by the bank, with who you split it with (none: just you). */
function spending(ledger: Ledger, tz: TimeZone): Split[] {
  return ledger.rows.flatMap((row) => {
    if (row.removed || row.amount >= 0) return [];
    const labels = effectiveLabels(ledger, row);
    if (labels.type !== "Spending") return [];
    const people = labels.shares.filter((s) => s.person !== ME && s.amount !== 0).map((s) => s.person);
    return [{ rowId: row.id, merchant: normalize(row.name), date: purchaseDate(row, tz), people }];
  });
}

/**
 * The suggestions for each money-out row asked about, from one pass over
 * your spending: per person, how many rows you split with them, at which
 * merchant, and their two latest days, and how many rows you answered at each
 * merchant, so each row's suggestion takes its own split out without reading
 * the ledger again (linear in the ledger, as `indexLedger` is). A row never
 * counts toward its own suggestion. A row still in `toReview` (every screen
 * passes the same To review) counts only once split: until you answer one,
 * it's no sign you went alone, so the card and the Split sheet agree.
 */
export function suggestSplits(ledger: Ledger, rowIds: readonly RowId[], tz: TimeZone, toReview: readonly RowId[]): Record<RowId, SplitSuggestion> {
  const at = indexLedger(ledger);
  const asked = new Set(toReview);
  const spent = spending(ledger, tz);
  const all = spent.filter((s) => s.people.length > 0);
  // Your rows at each merchant you've answered: every split, and every just-you row that isn't still asked about
  // (a row waiting in To review is "just me" only until you say, so it's no evidence you went alone).
  const answered = (s: Split) => s.people.length > 0 || !asked.has(s.rowId);
  const visits = new Map<string, number>();
  for (const s of spent) if (answered(s)) visits.set(s.merchant, (visits.get(s.merchant) ?? 0) + 1);
  const spentById = new Map(spent.map((s) => [s.rowId, s]));
  const friends = ledger.people.filter((p) => p.id !== ME).map((p) => p.id);
  const listed = new Map(friends.map((p, i) => [p, i]));
  const times = new Map<PersonId, number>();
  const here = new Map<string, number>(); // `${merchant}\u0000${person}` → rows
  const latest = new Map<PersonId, { date: LocalDate; rowId: RowId }[]>(); // the two latest, newest first
  const own = new Map<RowId, Split>();
  for (const s of all) {
    own.set(s.rowId, s);
    for (const p of s.people) {
      if (!listed.has(p)) continue;
      times.set(p, (times.get(p) ?? 0) + 1);
      const key = `${s.merchant}\u0000${p}`;
      here.set(key, (here.get(key) ?? 0) + 1);
      const top = [...(latest.get(p) ?? []), { date: s.date, rowId: s.rowId }].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1)).slice(0, 2);
      latest.set(p, top);
    }
  }
  const out: Record<RowId, SplitSuggestion> = {};
  for (const rowId of rowIds) {
    const row = at.row(rowId);
    if (!row || row.amount >= 0) continue;
    const merchant = normalize(row.name);
    // This row's own split, if it has one, isn't evidence for itself.
    const mine = own.get(rowId);
    const self = (p: PersonId) => (mine?.people.includes(p) ? 1 : 0);
    const rank = (p: PersonId) => ({
      times: (times.get(p) ?? 0) - self(p),
      here: (here.get(`${merchant}\u0000${p}`) ?? 0) - (mine && mine.merchant === merchant ? self(p) : 0),
      last: (latest.get(p) ?? []).find((x) => x.rowId !== rowId)?.date ?? "",
    });
    const ranks = new Map(friends.map((p) => [p, rank(p)]));
    const r = (p: PersonId) => ranks.get(p) ?? { times: 0, here: 0, last: "" };
    const order = (p: PersonId) => listed.get(p) ?? 0;
    // Your other rows here: the evidence a split with someone is weighed against, never this row itself.
    const itself = spentById.get(rowId);
    const of = (visits.get(merchant) ?? 0) - (itself && itself.merchant === merchant && answered(itself) ? 1 : 0);
    const ticked = friends.flatMap((p) => (r(p).here >= PRETICK_TIMES && r(p).here * 2 > of ? [{ person: p, times: r(p).here, of }] : []));
    ticked.sort((a, b) => b.times - a.times || order(a.person) - order(b.person));
    const isTicked = new Set(ticked.map((t) => t.person));
    const rest = friends
      .filter((p) => !isTicked.has(p))
      .sort((a, b) => r(b).times - r(a).times || (r(a).last === r(b).last ? order(a) - order(b) : r(a).last < r(b).last ? 1 : -1));
    out[rowId] = { ticked, order: [...ticked.map((t) => t.person), ...rest] };
  }
  return out;
}

/**
 * Your friends in one order for every card, row by row the same: by how many rows you split with them, then the
 * latest of those, then as listed. Nothing about any one row (its merchant, a pre-tick) moves anyone, so the faces,
 * and the number keys on them, stay put from card to card ("most split with first").
 */
export function splitOrder(ledger: Ledger, tz: TimeZone): PersonId[] {
  const friends = ledger.people.filter((p) => p.id !== ME).map((p) => p.id);
  const listed = new Map(friends.map((p, i) => [p, i]));
  const times = new Map<PersonId, number>();
  const latest = new Map<PersonId, LocalDate>();
  for (const s of spending(ledger, tz)) {
    for (const p of s.people) {
      if (!listed.has(p)) continue;
      times.set(p, (times.get(p) ?? 0) + 1);
      if (s.date > (latest.get(p) ?? "")) latest.set(p, s.date);
    }
  }
  const last = (p: PersonId) => latest.get(p) ?? "";
  return [...friends].sort((a, b) => (times.get(b) ?? 0) - (times.get(a) ?? 0) || (last(a) === last(b) ? (listed.get(a) ?? 0) - (listed.get(b) ?? 0) : last(a) < last(b) ? 1 : -1));
}

/** Whether a row looks like a split: someone is pre-ticked on it (Home's "N look like splits" uses this same rule). */
export const looksLikeSplit = (s: SplitSuggestion | undefined) => !!s && s.ticked.length > 0;

/**
 * Who sent money in (`senderMatch`): a name you told Tab they go by, else the one person whose name is exactly who
 * the row names (`party`: Venmo's sender, the person in "Zelle from Alex Chen"; else the row's name), ignoring case
 * and extra spaces. No match, or two people with that name, is null: Tab asks, it never guesses.
 */
export function senderOf(ledger: Ledger, row: Row): PersonId | null {
  return senderMatch(ledger, row)?.person ?? null;
}

/**
 * Who sent a payment, and how Tab knows: a name you told it they go by ("Sam P" is Sam Park: `remembered`), else
 * the one person with exactly the row's name (`name`). Nothing fuzzy; two people with that name match no one.
 * Only a name the row reads as a person (`party`: Venmo's sender, a Zelle name) can be remembered, so a bank's
 * "Mobile deposit" never becomes anyone.
 */
export function senderMatch(ledger: Ledger, row: Row): { person: PersonId; how: "name" | "remembered" } | null {
  if (row.amount <= 0) return null;
  const known = row.party ? rememberedAs(ledger, row.party) : null;
  if (known) return { person: known, how: "remembered" };
  const named = row.party ?? row.name;
  const matches = ledger.people.filter((p) => p.id !== ME && sameName(p.name, named));
  return matches.length === 1 && matches[0] ? { person: matches[0].id, how: "name" } : null;
}

/**
 * Whether saying `person` sent a payment named `party` teaches Tab that name (the write path then remembers it): only
 * a name the row reads as a person, not already their own, and not exactly another of your people's own name.
 */
export function teachesName(people: readonly { id: PersonId; name: string }[], party: string | null | undefined, person: PersonId): boolean {
  const name = party?.trim();
  const who = people.find((p) => p.id === person && p.id !== ME);
  if (!name || !who || sameName(who.name, name)) return false;
  return !people.some((p) => p.id !== person && p.id !== ME && sameName(p.name, name));
}

/** The person a sender name is remembered as, if they're still one of yours. */
export function rememberedAs(ledger: Ledger, name: string): PersonId | null {
  const known = (ledger.senderNames ?? []).find((n) => sameName(n.name, name));
  return known && ledger.people.some((p) => p.id === known.person && p.id !== ME) ? known.person : null;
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
  /** That person's open shares, newest first: a payback is most often for something recent. */
  shares: OpenShareRef[];
  /** What the payment has that isn't linked yet. */
  budget: Cents;
}

/**
 * What a money-in card asks: is this <person> paying you back, and for which
 * shares. Their open shares, newest first, with nothing ticked: which ones it
 * pays is always yours to say (Tab never guesses it, by date or by amount).
 * `person` overrides the sender (you picked who it's from).
 */
export function suggestPayback(ledger: Ledger, paymentRowId: RowId, tz: TimeZone, person?: PersonId): PaybackSuggestion | null {
  const at = indexLedger(ledger);
  const row = at.row(paymentRowId);
  if (!row || row.amount <= 0 || row.removed) return null;
  const who = person ?? senderOf(ledger, row);
  const budget = leftOnPayment(ledger, paymentRowId, at);
  if (!who) return { person: null, shares: [], budget };
  const shares = openSharesOf(ledger, who, tz, at)
    .reverse()
    .map((share) => ({ share, open: openWith(ledger, at, share) }));
  return { person: who, shares, budget };
}

/** What's still open on a share, read through one index. */
const openWith = (ledger: Ledger, at: LedgerIndex, share: ShareRef): Cents => owedOn(ledger, share, at) - at.settledOn(share);
