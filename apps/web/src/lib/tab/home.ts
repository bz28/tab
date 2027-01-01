/**
 * What Home shows for a period (`HomeView`, worked out on the server by `lib/server/screens/home.ts`, every number the
 * ledger's), and the words and links around its numbers: what each one opens in Activity, and the line over Activity
 * when it lists one of them.
 */
import { UNCATEGORIZED, type Cents, type Counted, type LocalDate, type Totals } from "@tab/ledger";

import type { Category } from "@/lib/labels/state";
import type { TabView } from "@/lib/tab/screen";

import { periodLabel, periodOf, type Period } from "./period";
import { categoryName, NO_CATEGORY, noFilters, type Filters, type RowView } from "./views";

/** The category bar shows this many categories; the rest go in Other. */
export const TOP_CATEGORIES = 5;
/** Recent rows on Home. */
export const RECENT_ROWS = 4;

export interface HomeGroup {
  /** A category id, or UNCATEGORIZED for rows with none. */
  categoryId: string;
  category: Category | undefined;
  yourSpend: Cents;
}

export interface HomeView {
  totals: Totals;
  groups: HomeGroup[];
  /** Your spend in every other category (it can be below $0 when refunds outweigh it). */
  other: Cents;
  /** The groups Other adds up (category ids, or UNCATEGORIZED): what its line opens. */
  otherGroups: string[];
  /** Today's balance, all time: the same whatever the period. */
  owedToYou: Cents;
  /** "$X left": what's not linked yet across every payment (all time, like owed to you), and how many payments it's on. */
  moneyLeft: { cents: Cents; payments: number };
  recent: RowView[];
  beforeTab: "all" | "some" | "none";
  /** No bank or Venmo connected yet. */
  noAccounts: boolean;
  /**
   * Everyone whose balance today isn't $0, most owed first: what for (their open shares, oldest first), and their
   * Venmo username if saved. Adds up to `owedToYou`; a balance below $0 is money you owe them.
   */
  owing: Owing[];
  /** The oldest share still open, and how many days ago it was. */
  oldest: { what: string; date: LocalDate; daysAgo: number } | null;
  /** To sort: payments in the period in No category that aren't as the bank labeled them (Activity's To sort view): how many, and what they add to your spend. */
  needCategory: { payments: number; cents: Cents };
}

export interface Owing {
  person: string;
  name: string;
  /** Their balance today: below $0 when you owe them ("You owe Sam $10.00"). */
  owes: Cents;
  /** "Ticketmaster + Bar Goto": each open share's row once, oldest first. */
  what: string;
  venmoHandle: string | null;
}

/**
 * Activity's filters for a period's rows: what "See all" opens, and with
 * `counts`, what each of Home's numbers opens: exactly the rows it adds up.
 */
export const periodFilters = (period: Period, more: Partial<Filters> = {}): Filters => ({
  ...noFilters,
  from: period.from,
  to: period.to,
  ...more,
});

/** Each of Home's numbers in words: its name, and what it is of the rows listed under it. */
const countedWords: Record<Counted, { name: string; meaning: string }> = {
  yourSpend: { name: "Your spend", meaning: "your share of these payments" },
  totalPaid: { name: "Total paid", meaning: "what these payments took from your accounts" },
  paidForOthers: { name: "Paid for others", meaning: "other people's shares of these payments" },
  pending: { name: "Pending", meaning: "your spend the bank hasn't finished yet" },
};

/** A place filter's name, as Activity's line and chip say it: the server's, over your whole history (`ActivityPage.placeName`), else the key. */
export const placeLabel = (page: { placeName: string | null } | null | undefined, place: string): string => page?.placeName ?? place;

/**
 * The line over Activity when it lists exactly one of Home's numbers (`counts`): "Your spend in December 2026",
 * and what that number is of these rows. The amount beside it is the ledger's total for the rows listed, so it is
 * the number on Home. None once another filter or a search narrows the list (then it's no longer that number).
 */
export function countedHeading(tab: Pick<TabView, "state">, f: Filters, placeName: string | null = null): { title: string; meaning: string; counted: Counted } | null {
  if (!f.counts || f.view !== "all" || f.q.trim() || f.account || f.type || f.person || (f.category && f.groups)) return null;
  // Category groups and places are your spend's: under another number they'd name the wrong thing.
  if ((f.groups || f.category || f.place) && f.counts !== "yourSpend") return null;
  const when = f.from && f.to ? ` in ${periodLabel(periodOf(f.from, f.to))}` : "";
  const { state } = tab;
  const groupName = (id: string) => (id === UNCATEGORIZED ? "No category" : categoryName(state, id));
  // What the payments are: a category (its own payments, not in a subcategory, with `own`), a group, or Other.
  const what =
    f.groups?.length === 1
      ? groupName(f.groups[0] ?? "")
      : f.groups
        ? "Other"
        : f.category === NO_CATEGORY
          ? "No category"
          : f.category
            ? f.own
              ? `${categoryName(state, f.category)}, not in a subcategory`
              : categoryName(state, f.category)
            : null;
  // A place by the name the server gave it over your whole history (`ActivityPage.placeName`), as Insights names it.
  if (f.place) return { title: `${placeName ?? f.place}${what ? ` · ${what}` : ""}${when}`, meaning: "your spend", counted: f.counts };
  if (f.groups && f.groups.length > 1) return { title: `Other${when}`, meaning: `your spend in ${new Intl.ListFormat("en-US").format(f.groups.map(groupName))}`, counted: f.counts };
  if (what) return { title: `${what}${when}`, meaning: "your spend", counted: f.counts };
  const words = countedWords[f.counts];
  return { title: `${words.name}${when}`, meaning: words.meaning, counted: f.counts };
}
