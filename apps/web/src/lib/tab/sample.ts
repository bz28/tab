/**
 * The screens' starting point: the made-up December from @tab/fixtures (rows
 * exactly as the bank sent them), plus a few labels, links and transfer
 * pairs so the list shows splits, paybacks, a "$X left" and a pick to make.
 * Everything else waits in To review. The database replaces this in PR 4.
 */
import { accounts, categories, december, START_DATE } from "@tab/fixtures";
import { linkToShares, ME, retype, splitCustom, splitEven, type Ledger, type Result } from "@tab/ledger";

import type { Category, CategoryColor, HistoryEntry, TabState } from "./state";

const unwrap = <T,>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`The sample December doesn't add up: ${result.error.code}`);
  return result.value;
};

/** Your categories: the fixtures' own, each with a color, grouped under three parents. */
const groups: { id: string; name: string; color: CategoryColor }[] = [
  { id: "food", name: "Food & drink", color: "amber" },
  { id: "fun", name: "Fun", color: "purple" },
  { id: "money", name: "Money", color: "gray" },
];
const placement: Record<string, { parentId: string | null; color: CategoryColor }> = {
  restaurants: { parentId: "food", color: "blue" },
  groceries: { parentId: "food", color: "green" },
  bars: { parentId: "food", color: "red" },
  concerts: { parentId: "fun", color: "purple" },
  entertainment: { parentId: "fun", color: "pink" },
  travel: { parentId: null, color: "teal" },
  gifts: { parentId: null, color: "red" },
  fees: { parentId: "money", color: "gray" },
  income: { parentId: "money", color: "green" },
  transfer: { parentId: "money", color: "gray" },
};

export const sampleCategories: Category[] = [
  ...groups.map((g) => ({ ...g, parentId: null, archived: false })),
  ...categories.map((c) => ({
    id: c.id,
    name: c.name,
    archived: false,
    ...(placement[c.id] ?? { parentId: null, color: "gray" as const }),
  })),
];

/** The bank's category words → yours. The fake bank uses the fixtures' names. */
export const sampleBankMap: Record<string, string | null> = Object.fromEntries(categories.map((c) => [c.name, c.id]));

/** Transfers Tab paired on its own: the hidden bank row → the row that counts. */
const pairs: Record<string, string> = {
  "chase-venmo-sushi": "venmo-sam-sushi",
  "card-payment-in": "card-payment-out",
  "chase-venmo-transfer-in": "venmo-transfer-out",
};

function labeledDecember(): Ledger {
  // The bank replaced the pending Lilia row with the posted one (tip included).
  let ledger: Ledger = {
    ...december,
    rows: december.rows.map((r) => (r.id === "lilia-pending" ? { ...r, removed: true } : r)),
  };
  ledger = unwrap(
    splitCustom(ledger, "tickets", [
      { person: ME, amount: -6000 },
      { person: "alex", amount: -7000 },
      { person: "sam", amount: -7000 },
    ]),
  ).ledger;
  ledger = unwrap(splitEven(ledger, "dinner-tacos", [ME, "alex"])).ledger;
  ledger = unwrap(splitEven(ledger, "lilia-posted", [ME, "sam"])).ledger;
  ledger = unwrap(linkToShares(ledger, "venmo-alex-tickets", [{ share: { rowId: "tickets", person: "alex" }, amount: 7000 }])).ledger;
  // Alex's $150 covers his dinner share; the rest waits as "$X left".
  ledger = unwrap(linkToShares(ledger, "venmo-alex-150", [{ share: { rowId: "dinner-tacos", person: "alex" }, amount: 4000 }])).ledger;

  const labels = { ...ledger.labels };
  const asIs = (id: string) => {
    const row = ledger.rows.find((r) => r.id === id)!;
    return labels[id] ?? { type: row.amount < 0 ? ("Spending" as const) : ("Payback" as const), categoryId: row.bankCategoryId, mode: "even" as const, shares: [{ person: ME, amount: row.amount }] };
  };
  labels.tickets = { ...asIs("tickets"), categoryId: "concerts" };
  labels["venmo-sam-sushi"] = { ...asIs("venmo-sam-sushi"), categoryId: "restaurants" };
  for (const id of [...Object.keys(pairs), "card-payment-out", "venmo-transfer-out"]) {
    labels[id] = retype({ ...asIs(id), categoryId: null }, "Transfer");
  }
  return { ...ledger, labels };
}

const at = (day: string, time = "19:00") => `${day}T${time}:00-05:00`;
const entry = (id: string, row: string, when: string, who: HistoryEntry["who"], what: string, before: string, after: string): HistoryEntry => ({
  id,
  at: when,
  who,
  what,
  before,
  after,
  patches: [],
  rows: [row],
});

const sampleHistory: HistoryEntry[] = [
  entry("h-tickets-split", "tickets", at("2026-12-03"), "user", "Shares", "just me", "You $60, Alex $70, Sam $70"),
  entry("h-tickets-category", "tickets", at("2026-12-03", "19:02"), "user", "Category", "Entertainment", "Concerts"),
  entry("h-tickets-link", "tickets", at("2026-12-04"), "user", "Link", "Alex owes $70.00", "Paid back by Alex's Venmo"),
  ...Object.keys(pairs).map((hidden) =>
    entry(`h-pair-${hidden}`, hidden, at("2026-12-24", "06:00"), "rule", "Same money", "Counted", "Transfer (between my accounts)"),
  ),
];

/** A fresh copy of the made-up December, every time (nothing is shared between stores). */
export function sampleState(): TabState {
  const ledger = labeledDecember();
  return structuredClone({
    startDate: START_DATE,
    ledger,
    accounts,
    categories: sampleCategories,
    bankMap: sampleBankMap,
    // Rows you labeled or linked are reviewed; the rest wait in To review.
    reviewed: Object.fromEntries(
      [...Object.keys(ledger.labels), ...ledger.settlements.flatMap((s) => (s.kind === "link" ? [s.paymentRowId] : []))].map(
        (id) => [id, true as const],
      ),
    ),
    notes: { tickets: "Concert with Alex and Sam" },
    pairs,
    ties: { "chase-venmo-32": ["venmo-jordan-32", "venmo-alex-32"] },
    history: sampleHistory,
  });
}
