/**
 * To review as a queue, one card at a time: which card comes next, where you
 * are, and what Home's review bar says. Pure: the suggestions come from the
 * ledger (`suggestSplits`, `suggestPayback`), computed from what the server
 * read; nothing about them is stored. Your place in the queue (cards done and
 * skipped this run) lives in the browser only (`useReviewRun`).
 */
import { looksLikeSplit, ME, NEW_YORK, suggestSplits, type Cents, type PersonId, type SplitSuggestion } from "@tab/ledger";

import { formatCents } from "@/lib/money";
import type { TabView } from "@/lib/server/labels/read";

import { rowDate } from "./views";

/** Seconds a card takes, for "about N minutes". */
export const SECONDS_PER_CARD = 7;

/** The rows To review holds, oldest first (by purchase day, then posted day, name and id), so the queue reads like the month. */
export function reviewOrder(tab: TabView): string[] {
  const at = new Map(tab.rows.map((r) => [r.row.id, r.row]));
  return [...tab.toReview].sort((a, b) => {
    const x = at.get(a);
    const y = at.get(b);
    if (!x || !y) return a.localeCompare(b);
    return rowDate(x).localeCompare(rowDate(y)) || x.postedDate.localeCompare(y.postedDate) || x.name.localeCompare(y.name) || a.localeCompare(b);
  });
}

/** A card you finished this run: what it was, and the history entry its save wrote (Undo reads it). */
export interface DoneCard {
  rowId: string;
  entryId: string | null;
  kind: "split" | "payback" | "other";
  /** "Lilia split 3 ways · Alex and Sam owe $32.00 each": the undo bar's words. */
  words: string;
  /** When it was saved (ms, this browser's clock), for how long the run took. */
  at: number;
}

/** Where you are in To review this run (this browser tab only). */
export interface ReviewRun {
  done: DoneCard[];
  /** Skipped, in the order you skipped them: they come round again at the end. */
  skipped: string[];
  /** When this run started (ms), for "18 reviewed in 2 minutes". */
  startedAt: number;
}

export const newRun = (now: number): ReviewRun => ({ done: [], skipped: [], startedAt: now });

/**
 * The cards still to go, in order: To review oldest first, then what you
 * skipped, in the order you skipped it. Cards done this run never come back
 * (until their Undo). Coming back to the queue starts at the first of these.
 */
export function cardsLeft(order: readonly string[], run: Pick<ReviewRun, "done" | "skipped">): string[] {
  const done = new Set(run.done.map((d) => d.rowId));
  const waiting = new Set(order.filter((id) => !done.has(id)));
  const skipped = run.skipped.filter((id, i) => waiting.has(id) && run.skipped.indexOf(id) === i);
  const skippedSet = new Set(skipped);
  return [...order.filter((id) => waiting.has(id) && !skippedSet.has(id)), ...skipped];
}

/**
 * The run as the server sees it: a card counts as done only while its row is
 * out of To review. One whose change was undone anywhere (a row's history,
 * another tab) is back in the line, as Home's count says it is.
 */
export const withServer = (run: ReviewRun, order: readonly string[]): ReviewRun => {
  const waiting = new Set(order);
  return run.done.some((d) => waiting.has(d.rowId)) ? { ...run, done: run.done.filter((d) => !waiting.has(d.rowId)) } : run;
};

/** Skip a card: it goes to the back of the line (again, if it was skipped before). */
export const skip = (run: ReviewRun, rowId: string): ReviewRun => ({ ...run, skipped: [...run.skipped.filter((id) => id !== rowId), rowId] });

/** A card is done: it leaves the line. */
export const finish = (run: ReviewRun, card: DoneCard): ReviewRun => ({
  ...run,
  done: [...run.done.filter((d) => d.rowId !== card.rowId), card],
  skipped: run.skipped.filter((id) => id !== card.rowId),
});

/**
 * A card's change was undone: it can't be undone again (no entry), and it stays counted as it is. Whether it's
 * back in the line is the server's call, never the screen's: `withServer` drops it from done once its row is back
 * in To review; a row an earlier change still checks (its category saved) stays done, on any path (a held screen too).
 */
export const undone = (run: ReviewRun, rowId: string, words: string, at: number): ReviewRun =>
  finish(run, { rowId, entryId: null, kind: "other", words, at });

/** "i of N": the card you're on, counting the ones done this run, and the whole run's size. */
export function progress(run: ReviewRun, left: readonly string[], current: string | null): { at: number; of: number } {
  const of = run.done.length + left.length;
  const index = current ? left.indexOf(current) : -1;
  return { at: Math.min(of, run.done.length + (index < 0 ? 0 : index) + 1), of };
}

/** What a run did: cards, splits and paybacks, and whole minutes from its start to its last card (at least 1), for All caught up. */
export const tally = (run: ReviewRun) => ({
  minutes: Math.max(1, Math.round((Math.max(run.startedAt, ...run.done.map((d) => d.at)) - run.startedAt) / 60_000)),
  reviewed: run.done.length,
  splits: run.done.filter((d) => d.kind === "split").length,
  paybacks: run.done.filter((d) => d.kind === "payback").length,
});

/** The suggestions for every money-out row in To review, and any `also` (the card on screen once it's left To review), by the ledger's rule in one pass. */
export function splitSuggestions(tab: TabView, also: readonly string[] = []): Record<string, SplitSuggestion> {
  return suggestSplits(tab.state.ledger, [...new Set([...tab.toReview, ...also])], NEW_YORK);
}

/** Home's review bar: how many wait, about how long they'll take, and how many look like splits (the same rule that pre-ticks a face). */
export function reviewBar(tab: TabView): { count: number; minutes: number; splits: number } {
  const count = tab.toReview.length;
  const suggestions = splitSuggestions(tab);
  const splits = tab.toReview.filter((id) => !tab.ties[id] && !tab.pendingPicks[id] && looksLikeSplit(suggestions[id])).length;
  return { count, minutes: Math.max(1, Math.round((count * SECONDS_PER_CARD) / 60)), splits };
}

// ---------------------------------------------------------------- words

/** "Alex", "Alex and Sam", "Alex, Sam and Jordan". */
export function names(list: readonly string[]): string {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list.at(-1) ?? ""}`;
}

export const firstName = (name: string) => name.split(" ")[0] ?? name;

/**
 * The undo bar's words for a split: "Lilia split 3 ways · Alex and Sam owe
 * $32.00 each", or each amount when they differ. `shares` are the split's
 * shares as saved (signed like the row); amounts are shown as positive cents.
 */
export function splitWords(merchant: string, shares: readonly { person: PersonId; amount: Cents }[], nameOf: (p: PersonId) => string): string {
  const others = shares.filter((s) => s.person !== ME && s.amount !== 0);
  const mine = shares.some((s) => s.person === ME && s.amount !== 0);
  if (others.length === 0) return `${merchant}: just you`;
  const owe = (s: { person: PersonId; amount: Cents }) => `${firstName(nameOf(s.person))} owes ${formatCents(Math.abs(s.amount))}`;
  const amounts = new Set(others.map((s) => Math.abs(s.amount)));
  const who =
    others.length === 1
      ? owe(others[0] ?? { person: "", amount: 0 })
      : amounts.size === 1
        ? `${names(others.map((s) => firstName(nameOf(s.person))))} owe ${formatCents(Math.abs(others[0]?.amount ?? 0))} each`
        : others.map(owe).join(", ");
  return mine ? `${merchant} split ${others.length + 1} ways · ${who}` : `${merchant}: not yours · ${who}`;
}
