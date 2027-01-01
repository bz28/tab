/**
 * To review as a queue, one card at a time: which card comes next, where you
 * are, and what Home's review bar says. Pure: the suggestions come from the
 * ledger (`suggestSplits`, `suggestPayback`), computed from what the server
 * read; nothing about them is stored. Your place in the queue (cards done and
 * skipped this run) lives in the browser only (`useReviewRun`).
 */
import { evenShares, leftOnPayment, looksLikeSplit, ME, type Cents, type Ledger, type PersonId, type RowId } from "@tab/ledger";

import type { Change } from "@/lib/labels/changes";
import { draftedState, draftRows, draftThatMakes, type Draft, type DraftView } from "@/lib/labels/drafts";
import { neighbourIndex } from "@/lib/labels/slice";
import { onlyDrafted } from "@/lib/labels/lists";
import type { TabState } from "@/lib/labels/state";
import { formatDay } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import type { TabView } from "@/lib/tab/screen";

import { rowDate, type RowView } from "./views";
import { formatCount } from "@/lib/counts";

/** Seconds a card takes, for "about N minutes". */
export const SECONDS_PER_CARD = 7;

/**
 * The rows To review holds, oldest first (by purchase day, then posted day, name and id), so the queue reads like the
 * month. A match to pick ("which payment is this the same money as?") comes right before the first payment it's
 * about: it's dated by the earliest of itself and its matches, and goes first on that day, so you answer it before
 * you answer those payments one by one.
 */
export function reviewOrder(tab: TabView): string[] {
  const at = new Map(tab.rows.map((r) => [r.row.id, r.row]));
  const day = (id: string): string => {
    const row = at.get(id);
    const own = row ? rowDate(row) : "";
    const about = (tab.ties[id] ?? []).flatMap((m) => {
      const r = at.get(m);
      return r ? [rowDate(r)] : [];
    });
    return [own, ...about].reduce((a, b) => (b < a ? b : a));
  };
  const asks = (id: string) => (tab.ties[id] ? 0 : 1);
  return [...tab.toReview].sort((a, b) => {
    const x = at.get(a);
    const y = at.get(b);
    if (!x || !y) return a.localeCompare(b);
    return day(a).localeCompare(day(b)) || asks(a) - asks(b) || rowDate(x).localeCompare(rowDate(y)) || x.postedDate.localeCompare(y.postedDate) || x.name.localeCompare(y.name) || a.localeCompare(b);
  });
}

/** Where a card stands: nothing chosen yet, drafted (waits for Confirm), or drafted and changed underneath (look again). */
export type CardState = "todo" | "drafted" | "look";

export interface QueueCard {
  rowId: string;
  state: CardState;
  draft: DraftView | null;
  /** You skipped it this sitting: it waits after the rest (`skippedLast`), marked Skipped. */
  skipped?: boolean;
}

/**
 * The queue: every card left, To review oldest first. A draft keeps its card in the queue until it's confirmed,
 * even once its row left To review elsewhere (then it asks you to look again). A dropped draft's card is gone.
 * Confirmed cards leave; nothing else takes a card out.
 */
export function reviewQueue(tab: TabView): QueueCard[] {
  const drafts = new Map(tab.drafts.filter((d) => d.status !== "dropped").map((d) => [d.rowId, d]));
  const here = new Set(tab.rows.map((r) => r.row.id));
  const ids = [...new Set([...tab.toReview, ...[...drafts.keys()].filter((id) => here.has(id))])];
  return reviewOrder({ ...tab, toReview: ids }).map((rowId) => {
    const draft = drafts.get(rowId) ?? null;
    return { rowId, draft, state: !draft ? "todo" : draft.status === "look" ? "look" : "drafted" };
  });
}

/**
 * The queue with the cards you skipped this sitting after every other, in the order you skipped them, marked
 * Skipped: the one card you can't answer yet never comes back on top. Only cards still to do move (an answered one
 * is answered). Pure.
 */
export function skippedLast(queue: readonly QueueCard[], skipped: readonly string[]): QueueCard[] {
  const at = new Map(skipped.map((id, i) => [id, i]));
  const waits = (c: QueueCard) => c.state === "todo" && at.has(c.rowId);
  return [
    ...queue.filter((c) => !waits(c)),
    ...queue
      .filter(waits)
      .sort((a, b) => (at.get(a.rowId) ?? 0) - (at.get(b.rowId) ?? 0))
      .map((c) => ({ ...c, skipped: true })),
  ];
}

/** Whether a row has a card in To review: Link on its screen opens that card, so its drafts compose in one place. */
export const inReview = (tab: TabView, rowId: string): boolean => reviewQueue(tab).some((c) => c.rowId === rowId);

/** Which card To review shows for a row: a match to pick, a pending pick, a pair whose amounts differ, money in (who paid you back), or money out. */
export function cardKind(view: Pick<RowView, "tie" | "pendingPick" | "postedAs" | "pairCheck" | "row">): "tie" | "pendingPick" | "postedAs" | "pairCheck" | "payback" | "spend" {
  if (view.tie) return "tie";
  if (view.pendingPick) return "pendingPick";
  if (view.postedAs) return "postedAs";
  if (view.pairCheck) return "pairCheck";
  return view.row.amount > 0 ? "payback" : "spend";
}

/** Whether a row's card in To review is its payback card (who paid you back), the one place a payback can be answered. */
export function paybackCardIn(tab: TabView, rowId: string): boolean {
  const view = tab.rows.find((r) => r.row.id === rowId);
  return !!view && inReview(tab, rowId) && cardKind(view) === "payback";
}

/**
 * Where Link goes for money in: its card in To review while that card is its payback card (drafts compose there),
 * else the Link sheet (a row whose card asks which payment it's the same money as can't link there).
 */
export function linkHref(tab: TabView, rowId: string, back: string): string {
  return paybackCardIn(tab, rowId)
    ? `/review?row=${encodeURIComponent(rowId)}`
    : `/activity/${encodeURIComponent(rowId)}/link?back=${encodeURIComponent(back)}`;
}

/**
 * Where "Open in To review" goes for a share only drafted there, from a payment's payback list outside To review:
 * the payment's own payback card when it has one (link it there, as an answer), else the card whose draft makes the
 * share (`draftCardFor`). Never a card that can't answer it.
 */
export function draftedShareHref(tab: TabView, paymentId: string, share: { rowId: string; person: string }): string {
  return `/review?row=${encodeURIComponent(paybackCardIn(tab, paymentId) ? paymentId : draftCardFor(tab, share))}`;
}

/**
 * The To review card whose draft makes this share (the split drafted on its purchase, or a drafted payback that grows
 * the sender a share of it): found by planning the drafts in Save's order and seeing which one first makes it, so it
 * is never a card whose answer has nothing to do with it. Where "Open in To review" goes to save it.
 */
export function draftCardFor(tab: TabView, share: { rowId: string; person: string }): string {
  const drafts = tab.drafts.filter((d) => d.status !== "dropped");
  const maker = draftThatMakes(tab.state, drafts, { who: "user", newId: placeholderIds() }, (state) => !onlyDrafted(state, share));
  return maker ?? share.rowId;
}

/**
 * The rows To review's drafts can change (each draft's own row, the rows it names, `draftRows`, and one step from
 * those, `neighbourIndex`): every one is in each screen's slice, and a long list read as saved (every purchase,
 * every charge) is right everywhere else once the drafts are laid on these (`withDrafted`).
 */
export function draftedRows(tab: TabView): Set<RowId> {
  const near = neighbourIndex(tab.state, tab.pendingPicks);
  const named = tab.drafts.filter((d) => d.status !== "dropped").flatMap((d) => draftRows(d.rowId, d.draft));
  return new Set(named.flatMap((id) => [id, ...near(id)]));
}

/** Placeholder ids for people a draft would add, in order, the same each time: never sent (cards answer them by name). */
const placeholderIds = () => {
  let n = 0;
  return () => `planned-${n++}`;
};

/**
 * Your state with To review's drafts planned on top (`draftedState`, the write path's own plan): the shares a drafted
 * split makes, what a drafted payback takes. `except`: a card's own draft is left out (it's what the card is
 * answering). Display only; Confirm checks everything on the server.
 */
export function plannedState(tab: TabView, except?: string): TabState {
  const drafts = tab.drafts.filter((d) => d.status !== "dropped");
  if (drafts.length === 0) return tab.state;
  // Someone new a draft adds gets a placeholder id here (the same on every pass): only the server makes real ones.
  return draftedState(tab.state, drafts, { who: "user", newId: placeholderIds() }, except);
}

/** The one count, everywhere (the header, Home, the nav): cards left, and how many are to do, drafted and to look at again. */
export function queueCounts(queue: readonly QueueCard[]): { left: number; toDo: number; drafted: number; look: number } {
  return {
    left: queue.length,
    toDo: queue.filter((c) => c.state === "todo").length,
    drafted: queue.filter((c) => c.state === "drafted").length,
    look: queue.filter((c) => c.state === "look").length,
  };
}

/** A card still waiting for you: To do, or changed underneath. */
const waiting = (c: QueueCard) => c.state !== "drafted";

/**
 * The card after `current`: the next one still waiting for you, going round from the top once (so a card you
 * skipped comes round again); none when every card is drafted (then the summary shows).
 */
export function nextCard(queue: readonly QueueCard[], current: string | null): string | null {
  const i = current ? queue.findIndex((c) => c.rowId === current) : -1;
  const after = [...queue.slice(i + 1), ...queue.slice(0, Math.max(0, i))];
  return after.find(waiting)?.rowId ?? null;
}

/** Where coming back starts: the first card still waiting for you; none when every card is drafted. */
export const firstCard = (queue: readonly QueueCard[]): string | null => queue.find(waiting)?.rowId ?? null;

/**
 * Where Back goes: the last card you were on that's still in the queue (`trail`, the cards you left, oldest first),
 * so ← right after → returns to the card you skipped, wherever it waits now; with none, the card before in the queue.
 * `at`: how much of the trail stays once you're back there.
 */
export function backTarget(trail: readonly string[], queue: readonly QueueCard[], current: string | null): { card: string; at: number } | null {
  for (let i = trail.length - 1; i >= 0; i--) {
    const id = trail[i];
    if (id && id !== current && queue.some((c) => c.rowId === id)) return { card: id, at: i };
  }
  const prev = previousCard(queue, current);
  return prev ? { card: prev, at: 0 } : null;
}

/** The card before `current` in the queue, drafted or not (Back). */
export function previousCard(queue: readonly QueueCard[], current: string | null): string | null {
  const i = current ? queue.findIndex((c) => c.rowId === current) : -1;
  return i > 0 ? (queue[i - 1]?.rowId ?? null) : null;
}

/** Home's review bar: the queue's own count, about how long what's waiting takes, and how many of those look like splits (the rule that pre-ticks a face). */
export function reviewBar(tab: TabView): ReturnType<typeof queueCounts> & { minutes: number; splits: number } {
  const queue = reviewQueue(tab);
  const counts = queueCounts(queue);
  const todo = queue.filter((c) => c.state === "todo").map((c) => c.rowId);
  // Each card's suggestion, by the ledger's rule over your whole history (worked out on the server).
  // Only a money-out card can be a split: never a match to pick, a pending pick or a pair to check (`cardKind`).
  const spendCard = (id: string) => {
    const view = tab.rows.find((r) => r.row.id === id);
    return !tab.ties[id] && !tab.pendingPicks[id] && !view?.pairCheck && !view?.postedAs;
  };
  const splits = todo.filter((id) => spendCard(id) && looksLikeSplit(tab.suggestions[id])).length;
  return { ...counts, minutes: Math.max(1, Math.round(((counts.toDo + counts.look) * SECONDS_PER_CARD) / 60)), splits };
}

// ---------------------------------------------------------------- words

/** "Alex", "Alex and Sam", "Alex, Sam and Jordan". */
export function names(list: readonly string[]): string {
  if (list.length <= 1) return list[0] ?? "";
  return `${list.slice(0, -1).join(", ")} and ${list.at(-1) ?? ""}`;
}

export const firstName = (name: string) => name.split(" ")[0] ?? name;

// ---------------------------------------------------------------- the summary

/** The summary's groups, in the order it lists them. */
export const SUMMARY_GROUPS = ["Still no category", "Splits", "Just you", "Paybacks", "Income, transfers and refunds", "Matches", "Categories"] as const;
export type SummaryGroup = (typeof SUMMARY_GROUPS)[number];

/** What one draft says, in words: its group, what it does ("split 2 with Jordan (you $24.00 · Jordan $24.00)"), and the whole line, which says which payment. */
export interface DraftLine {
  group: SummaryGroup;
  /** What it does, without the payment: for a mark on the payment itself ("Not saved yet: split 2 with Jordan"). */
  what: string;
  /** The whole line, with the payment's name, amount and day: "Jordan Lee −$30.00 · Dec 11 → just you". */
  words: string;
}

/**
 * What one draft will do, in a line for the summary: "Ticketmaster −$200.00 · Dec 3 → split 3 with Alex and Sam (you
 * $60.00 · Alex $70.00 · Sam $70.00)", "Alex Chen +$150.00 · Dec 12 → Los Tacos No. 1 $40.00 · $110.00 left", "Mobile
 * deposit +$500.00 · Dec 15 → Income", with the category it sets. Every line names its payment's amount and day, so two
 * drafts on the same name never read alike. `thisYear` ("2026"): a day in another year shows its year.
 */
export function draftLine(tab: TabView, rowId: string, draft: Draft, thisYear: string): DraftLine | null {
  const view = tab.rows.find((r) => r.row.id === rowId);
  if (!view) return null;
  const said = draftWhat(tab, view.row, draft, thisYear);
  if (!said) return null;
  // Spending you answered that would still have no category: first, under its own heading, so one pass leaves none behind.
  const category = draft.categoryId !== undefined ? draft.categoryId : view.labels.categoryId;
  if (draft.answer && asksForCategory(view, draft.answer) && !category) {
    // A category you picked on the card is already in the words ("· No category"); the row's own isn't.
    const what = draft.categoryId === undefined ? `${said.what} · No category` : said.what;
    return { group: "Still no category", what, words: `${head(view, thisYear)} → ${what}` };
  }
  return { ...said, words: `${head(view, thisYear)} → ${said.what}` };
}

/** The answers that leave money out as Spending, which counts in a category (a transfer or a match doesn't). */
const SPENDING_ANSWERS: ReadonlySet<Change["kind"]> = new Set(["justMe", "review", "splitEven", "splitCustom", "notMine"]);

/**
 * Whether a card's category matters, the one rule for its "No category · pick one" and the summary's "Still no
 * category": a money-out card (never a match or a pending pick, which have no category row) whose row is Spending
 * as answered (or, before an answer, as it is now).
 */
export function asksForCategory(view: Pick<RowView, "row" | "labels" | "tie" | "pendingPick" | "postedAs" | "pairCheck">, answer: Change | null | undefined): boolean {
  // Only a money-out card has a category row: a match or a pending pick to settle asks no category, whatever it's answered.
  if (cardKind(view) !== "spend") return false;
  return answer ? SPENDING_ANSWERS.has(answer.kind) : view.labels.type === "Spending";
}

/** A summary line's payment: its name, amount and day. */
const head = (view: TabView["rows"][number], thisYear: string) =>
  `${view.row.name} ${formatCents(view.row.amount, view.row.currency, { signed: true })} · ${formatDay(rowDate(view.row), thisYear)}`;

function draftWhat(tab: TabView, row: TabView["rows"][number]["row"], draft: Draft, thisYear: string): Omit<DraftLine, "words"> | null {
  const state = tab.state;
  const nameOf = (id: PersonId) => (id === ME ? "you" : firstName(state.ledger.people.find((p) => p.id === id)?.name ?? "someone"));
  const rowName = (id: string) => tab.rows.find((r) => r.row.id === id)?.row.name ?? "a purchase";
  /** Purchases a payback names: with each one's day when two share a name ("Los Tacos No. 1, Nov 25"). */
  const purchaseNames = (ids: readonly string[]) => {
    const seen = ids.map(rowName);
    return ids.map((id, i) => {
      const name = seen[i] ?? "a purchase";
      const other = tab.rows.find((r) => r.row.id === id)?.row;
      return seen.filter((n) => n === name).length > 1 && other ? `${name}, ${formatDay(rowDate(other), thisYear)}` : name;
    });
  };
  const category = draft.categoryId !== undefined ? (state.categories.find((c) => c.id === draft.categoryId)?.name ?? "No category") : null;
  const withCategory = (words: string) => (category ? `${words} · ${category}` : words);
  const shareWords = (shares: readonly { person: PersonId; amount: Cents }[]) =>
    shares.filter((s) => s.amount !== 0).map((s) => `${nameOf(s.person)} ${formatCents(Math.abs(s.amount))}`).join(" · ");
  /** "split 2 with Jordan", "split 3 with Alex and Sam", or "for Alex and Sam" when none of it is yours. */
  const splitWith = (people: readonly PersonId[]) => {
    const others = people.filter((p) => p !== ME);
    return people.includes(ME) ? `split ${formatCount(people.length)} with ${names(others.map(nameOf))}` : `for ${names(others.map(nameOf))}`;
  };
  const a = draft.answer;
  if (!a) return category ? { group: "Categories", what: category } : null;
  switch (a.kind) {
    case "splitEven":
    case "notMine": {
      const people = a.kind === "notMine" ? a.people.filter((p) => p !== ME) : a.people;
      const shares = evenShares(row.amount, people);
      return { group: "Splits", what: withCategory(`${splitWith(people)}${shares.ok ? ` (${shareWords(shares.value)})` : ""}`) };
    }
    case "splitCustom":
      return { group: "Splits", what: withCategory(`${splitWith(a.shares.filter((s) => s.amount !== 0).map((s) => s.person))} (${shareWords(a.shares)})`) };
    case "justMe":
      return { group: "Just you", what: withCategory("just you") };
    case "review": {
      // Checked as it is, so it says what it is: a payback left for later (all of it still to link), other money in
      // as its type (a pending pick's "counts on its own" on a paycheck), money out just you.
      const type = tab.rows.find((r) => r.row.id === row.id)?.labels.type;
      if (type === "Payback") return { group: "Paybacks", what: withCategory(`left unlinked · ${formatCents(leftOnPayment(state.ledger, row.id))} left`) };
      if (row.amount > 0) return { group: "Income, transfers and refunds", what: withCategory(type === "Transfer" ? "Transfer between my accounts" : (type ?? "Income")) };
      return { group: "Just you", what: withCategory("just you") };
    }
    case "setType":
      return { group: "Income, transfers and refunds", what: withCategory(a.type === "Transfer" ? "Transfer between my accounts" : a.type) };
    case "notPayback":
      return { group: "Income, transfers and refunds", what: withCategory("Income") };
    case "refund":
      return { group: "Income, transfers and refunds", what: withCategory(`Refund of ${rowName(a.of)}`) };
    case "link": {
      const linked = a.picks.reduce((sum, p) => sum + (p.amount ?? 0), 0);
      const named = purchaseNames(a.picks.flatMap((p) => ("rowId" in p.share ? [p.share.rowId] : [])));
      let n = 0;
      const what = a.picks.map((p) => ("rowId" in p.share ? `${named[n++] ?? ""} ${formatCents(p.amount ?? 0)}` : `owed before Tab ${formatCents(p.amount ?? 0)}`)).join(", ");
      const left = row.amount - linked;
      return { group: "Paybacks", what: withCategory(`${what}${left > 0 ? ` · ${formatCents(left)} left` : ""}`) };
    }
    case "paidBackFor": {
      const total = a.picks.reduce((sum, p) => sum + p.amount, 0);
      const named = purchaseNames(a.picks.flatMap((p) => ("rowId" in p ? [p.rowId] : [])));
      let n = 0;
      const what = a.picks.map((p) => ("rowId" in p ? `${named[n++] ?? ""} ${formatCents(p.amount)}` : `owed before Tab ${formatCents(p.amount)}`)).join(", ");
      const left = row.amount - total;
      return { group: "Paybacks", what: withCategory(`${what}${left > 0 ? ` · ${formatCents(left)} left` : ""}`) };
    }
    case "pickTie":
      return { group: "Matches", what: a.pick ? `the same money as ${rowName(a.pick)}, counted once` : "counts on its own" };
    case "keepPair": {
      // The pair's other row: its counted row on the hidden row's card, its hidden row on the counted row's (D15).
      const other = row.id === a.hiddenRowId ? tab.state.pairs[row.id] : a.hiddenRowId;
      return { group: "Matches", what: `still the same money as ${other ? rowName(other) : "its pair"}, counted once` };
    }
    case "unpair":
      return { group: "Matches", what: "not the same money: each counts on its own" };
    case "postedAs":
      return { group: "Matches", what: `the pending ${formatCents(Math.abs(tab.rows.find((r) => r.row.id === a.pendingRowId)?.row.amount ?? 0))} ${rowName(a.pendingRowId)} posted as this, counted once` };
    case "notPostedAs":
      return { group: "Matches", what: `not the pending ${rowName(a.pendingRowId)}: each counts on its own` };
    case "carryOver":
      return { group: "Matches", what: `the split from the pending ${formatCents(Math.abs(tab.rows.find((r) => r.row.id === a.fromRowId)?.row.amount ?? 0))} charge` };
    default:
      return category ? { group: "Categories", what: category } : null;
  }
}

/**
 * The people a draft is about, for their page's "not saved yet": everyone it gives a share (a split), whose shares it
 * links (a payback), or who it says paid you back for something (a person of yours; a new name isn't anyone yet).
 */
export function draftPeople(ledger: Ledger, draft: Draft): PersonId[] {
  const a = draft.answer;
  if (!a) return [];
  const people = (() => {
    switch (a.kind) {
      case "splitEven":
      case "notMine":
        return a.people;
      case "splitCustom":
        return a.shares.filter((s) => s.amount !== 0).map((s) => s.person);
      case "link":
        return a.picks.flatMap((p) => ("person" in p.share ? [p.share.person] : (ledger.startingBalances.find((b) => "startingBalanceId" in p.share && b.id === p.share.startingBalanceId)?.person ?? [])));
      case "paidBackFor":
        return "person" in a.from ? [a.from.person] : [];
      default:
        return [];
    }
  })();
  return [...new Set(people.filter((p) => p !== ME))];
}

/** A line Save writes or would write: what it says, and the answer itself (for Save's Undo, which puts it back as it was). */
export interface SaveLine {
  rowId: string;
  group: SummaryGroup;
  words: string;
  draft: Draft;
}

/**
 * What Save saves, the one rule for every Save button (To review's header, the summary, the app-wide bar, Home's
 * bar, a person's page): every answer not saved yet, except one that changed underneath (look again) and a payback
 * that needs a split that can't go with it. Each with why it's held back. One tap saves `going`; nothing asks again.
 */
export function readyToSave(tab: TabView, queue: readonly QueueCard[], thisYear: string): { lines: (SaveLine & { blocked: string | null })[]; going: string[] } {
  const base = queue.flatMap((c) => {
    const line = c.draft ? draftLine(tab, c.rowId, c.draft.draft, thisYear) : null;
    return line && c.draft
      ? [{ rowId: c.rowId, group: line.group, words: line.words, draft: c.draft.draft, blocked: c.draft.status === "look" ? (c.draft.why ?? "Changed since you answered") : null }]
      : [];
  });
  const lines = base.map((l) => {
    if (l.blocked) return l;
    const missing = needs(tab, l.draft).find((id) => base.find((b) => b.rowId === id)?.blocked);
    return missing ? { ...l, blocked: `Needs the ${tab.rows.find((r) => r.row.id === missing)?.row.name ?? "split"} split, which waits to be looked at again` } : l;
  });
  return { lines, going: lines.filter((l) => !l.blocked).map((l) => l.rowId) };
}

/** The cards with an answer not saved yet (drafted, or drafted and changed underneath): what the app-wide bar, Home and the sidebar count. */
export const notSaved = (queue: readonly QueueCard[]): QueueCard[] => queue.filter((c) => c.draft !== null);

/** The drafted rows a draft needs confirmed with it: a payback linking a share that only a drafted split makes. A dropped draft makes nothing, so nothing needs it. */
export function needs(tab: TabView, draft: Draft): string[] {
  const a = draft.answer;
  if (a?.kind !== "link") return [];
  const drafted = new Set(tab.drafts.filter((d) => d.status !== "dropped").map((d) => d.rowId));
  const live = (rowId: string, person: PersonId) => tab.rows.find((r) => r.row.id === rowId)?.labels.shares.some((s) => s.person === person && s.amount !== 0);
  return [...new Set(a.picks.flatMap((p) => ("rowId" in p.share && drafted.has(p.share.rowId) && !live(p.share.rowId, p.share.person) ? [p.share.rowId] : [])))];
}
