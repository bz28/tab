import { describe, expect, test } from "vitest";

import type { HistoryEntry } from "@/lib/server/labels/write-path";

import { bankWords } from "@/lib/labels/words";

import { ME, type RowType } from "@tab/ledger";

import { accountWords, shortBank } from "@/lib/labels/state";
import { parseCents } from "@/lib/money";

import { activeFilterCount, amountMatches, amountWords, badgesOf, biggestFirst, byMonth, filtersFrom, kindOf, placeOf, stepFrom, filtersToQuery, isUndone, linkOffer, noFilters, peopleOn, rowView, shortName, typesFor, views } from "./views";

const entry = (id: string, undoes?: string): HistoryEntry => ({
  id,
  entityId: id,
  at: "2026-12-28T22:00:00.000Z",
  who: "user",
  kind: "setType",
  what: "Type",
  before: "Spending",
  after: "Transfer",
  patches: [],
  rows: ["r"],
  ...(undoes ? { undoes } : {}),
});

describe("filters live in the address bar", () => {
  test("they read back the same, and junk is ignored", () => {
    const filters = { ...noFilters, view: "split" as const, q: "tacos", type: "Spending" as const, from: "2026-12-01" };
    expect(filtersFrom(new URLSearchParams(filtersToQuery(filters)))).toEqual(filters);
    expect(filtersFrom(new URLSearchParams("view=nope&type=Bogus&from=yesterday&atLeast=12.5&exactly=-3&sort=random"))).toEqual(noFilters);
  });

  test("T14 T16 an amount and the order read back the same; exactly wins over at least", () => {
    const filters = { ...noFilters, view: "review" as const, amount: { is: "atLeast" as const, cents: 5000 }, sort: "amount" as const };
    expect(filtersToQuery(filters)).toBe("?view=review&atLeast=5000&sort=amount");
    expect(filtersFrom(new URLSearchParams(filtersToQuery(filters)))).toEqual(filters);
    expect(filtersFrom(new URLSearchParams("exactly=1234&atLeast=5000")).amount).toEqual({ is: "exactly", cents: 1234 });
    // Any amount the sheet takes (parseCents: a safe integer of cents), however big, the address keeps.
    const huge = parseCents("12345678901234.56") ?? 0;
    expect(filtersFrom(new URLSearchParams(filtersToQuery({ ...noFilters, amount: { is: "atLeast", cents: huge } }))).amount).toEqual({ is: "atLeast", cents: huge });
    // Date order is the default, so it's never in the address.
    expect(filtersToQuery({ ...noFilters, sort: "date" })).toBe("");
  });
});

describe("T14 the amount filter", () => {
  test("at least matches that amount or more, either way the money went", () => {
    const over = { is: "atLeast" as const, cents: 5000 };
    expect(amountMatches(over, -5000)).toBe(true);
    expect(amountMatches(over, 5001)).toBe(true);
    expect(amountMatches(over, -4999)).toBe(false);
    expect(amountWords(over)).toBe("At least $50.00");
  });
  test("exactly matches only that amount, in or out", () => {
    const exact = { is: "exactly" as const, cents: 4700 };
    expect(amountMatches(exact, 4700)).toBe(true);
    expect(amountMatches(exact, -4700)).toBe(true);
    expect(amountMatches(exact, 4701)).toBe(false);
    expect(amountWords({ is: "exactly", cents: 249100 })).toBe("Exactly $2,491.00");
  });
  test("the Filters button counts it", () => {
    expect(activeFilterCount({ ...noFilters, amount: { is: "exactly", cents: 100 } })).toBe(1);
    // The order and the status aren't filters the button counts (the chips say them).
    expect(activeFilterCount({ ...noFilters, sort: "amount", view: "split" })).toBe(0);
  });
});

describe("T15 the quick chips", () => {
  test("All, To review, Split, Not linked, To sort; Transfers are a type, in Filters", () => {
    expect(views.map((v) => v.label)).toEqual(["All", "To review", "Split", "Not linked", "To sort"]);
  });
});

describe("T11 a list says what a row is once", () => {
  const view = (type: RowType, category?: { name: string }) =>
    ({ labels: { type }, category: category ? { id: "c", parentId: null, archived: false, color: "green", ...category } : undefined }) as unknown as Parameters<typeof kindOf>[0];
  test("Income filed under Income says it once", () => {
    expect(kindOf(view("Income", { name: "Income" }))).toMatchObject({ type: null, category: { name: "Income" } });
    expect(kindOf(view("Income", { name: " income " }))).toMatchObject({ type: null });
  });
  test("a type the category doesn't say is said before it", () => {
    expect(kindOf(view("Income", { name: "Gifts" }))).toMatchObject({ type: "Income", category: { name: "Gifts" } });
    expect(kindOf(view("Refund", { name: "Bars" }))).toMatchObject({ type: "Refund", category: { name: "Bars" } });
    expect(kindOf(view("Income"))).toMatchObject({ type: "Income", category: { name: "No category" } });
  });
  test("Spending is the usual, never said; a transfer or payback has no category", () => {
    expect(kindOf(view("Spending", { name: "Bars" }))).toMatchObject({ type: null, category: { name: "Bars" } });
    expect(kindOf(view("Spending"))).toMatchObject({ type: null, category: { name: "No category" } });
    expect(kindOf(view("Transfer", { name: "Transfer" }))).toEqual({ type: "Transfer", category: null });
    expect(kindOf(view("Payback"))).toEqual({ type: "Payback", category: null });
  });
});

describe("T10 short account names", () => {
  const row = {};
  test("a list names the bank and the last four", () => {
    expect(accountWords({ id: "a", name: "Sapphire Preferred", mask: "1007", kind: "credit", bank: "Chase" }, row, "short")).toBe("Chase ··1007");
  });
  test("T19 a bank with a long name is named as people call it: Amex, in every list; one not on the list keeps its name", () => {
    expect(accountWords({ id: "a", name: "Gold Card", mask: "1008", kind: "credit", bank: "American Express" }, row, "short")).toBe("Amex ··1008");
    expect(accountWords({ id: "a", name: "Gold Card", mask: "1008", kind: "credit", bank: " american  express " }, row, "short")).toBe("Amex ··1008");
    expect(accountWords({ id: "a", name: "Customized Cash", mask: "3310", kind: "credit", bank: "Bank of America" }, row, "short")).toBe("Bank of America ··3310");
    expect(accountWords({ id: "a", name: "Double Cash", mask: "5510", kind: "credit", bank: "Citibank Online" }, row, "short")).toBe("Citi ··5510");
    expect(accountWords({ id: "a", name: "Everyday Checking", mask: "7710", kind: "checking", bank: "Wells Fargo" }, row, "short")).toBe("Wells Fargo ··7710");
    // Only the list's form: the account's own screen and Filters keep its whole name.
    expect(accountWords({ id: "a", name: "Amex Gold Card", mask: "1008", kind: "credit", bank: "American Express" }, row, "withMask")).toBe("Amex Gold Card ··1008");
    expect(shortBank("American Express Bank")).toBe("American Express Bank");
  });
  test("no last four: its name; no bank known: its name and last four", () => {
    expect(accountWords({ id: "v", name: "Venmo", mask: null, kind: "venmo", bank: "Venmo" }, row, "short")).toBe("Venmo");
    // W8: Plaid sends Venmo a mask ("4442") no one recognizes: it reads "Venmo", with no digits, in every form.
    const venmo = { id: "v", name: "Venmo", mask: "4442", kind: "venmo", bank: "Venmo" } as const;
    expect(accountWords(venmo, row, "short")).toBe("Venmo");
    expect(accountWords(venmo, row, "withMask")).toBe("Venmo");
    expect(accountWords(venmo, row)).toBe("Venmo");
    expect(accountWords({ id: "a", name: "Chase Sapphire", mask: "4821", kind: "credit" }, row, "short")).toBe("Chase Sapphire ··4821");
    expect(accountWords({ id: "a", name: "Chase Sapphire", mask: "4821", kind: "credit", bank: "  " }, row, "short")).toBe("Chase Sapphire ··4821");
    expect(accountWords(undefined, row, "short")).toBe("Unknown account");
  });
  test("the other forms stay as they were; a row you added says how you paid", () => {
    const account = { id: "a", name: "Sapphire Preferred", mask: "1007", kind: "credit" as const, bank: "Chase" };
    expect(accountWords(account, row)).toBe("Sapphire Preferred");
    expect(accountWords(account, row, "withMask")).toBe("Sapphire Preferred ··1007");
    expect(accountWords(undefined, row)).toBe("");
    expect(accountWords(undefined, { added: { how: "Cash" } }, "short")).toBe("Added by you · Cash");
  });
});

describe("G13 undone", () => {
  test("an undo marks its change undone; undoing the undo brings it back", () => {
    expect(isUndone([entry("a"), entry("u", "a")], "a")).toBe(true);
    expect(isUndone([entry("a"), entry("u", "a"), entry("r", "u")], "a")).toBe(false);
    expect(isUndone([entry("a"), entry("u", "a"), entry("r", "u")], "u")).toBe(true);
    // A later edit to the row doesn't change it.
    expect(isUndone([entry("a"), entry("u", "a"), entry("b")], "a")).toBe(true);
  });
});

test("a row offers only the types that fit its direction (as the write path allows)", () => {
  const row = { id: "r", accountId: "a", currency: "USD" as const, name: "x", postedDate: "2026-12-01", pending: false, bankCategoryId: null };
  expect(typesFor({ ...row, amount: -100 })).toEqual(["Spending", "Transfer"]);
  expect(typesFor({ ...row, amount: 100 })).toEqual(["Income", "Payback", "Refund", "Transfer"]);
});

test("the bank's category words read like a person wrote them", () => {
  expect(bankWords("FOOD_AND_DRINK")).toBe("Food and drink");
  expect(bankWords("ENTERTAINMENT")).toBe("Entertainment");
});

describe("what a row's links section offers for money in", () => {
  // Whether money in can pay shares back is the ledger's (`canPayBack`, read on the server); pairing is the row's.
  const view = (fields: { removed?: boolean; canPayBack?: boolean; pairedWith?: string | null; type?: RowType }) =>
    ({
      row: { id: "r", amount: 2500, removed: fields.removed ?? false },
      canPayBack: fields.canPayBack ?? !fields.removed,
      pairedWith: fields.pairedWith ?? null,
      labels: { type: fields.type ?? "Payback" },
    }) as unknown as Parameters<typeof linkOffer>[0];

  test("money in that can pay shares back can be linked", () => {
    expect(linkOffer(view({}))).toEqual({ linkable: true, left: "link" });
  });
  test("a payment the bank removed says so, and offers no link", () => {
    expect(linkOffer(view({ removed: true }))).toEqual({ linkable: false, left: "removed" });
  });
  test("C18 money that can't pay anyone back, a paired row, or money you said is Income, offers no Link", () => {
    for (const v of [view({ canPayBack: false }), view({ pairedWith: "x" }), view({ type: "Income" })]) {
      expect(linkOffer(v)).toEqual({ linkable: false, left: "waiting" });
    }
  });
});

describe("the Activity chips say real things", () => {
  test("no chip shows a glossary placeholder: the money-in view is called Not linked", () => {
    expect(views.map((v) => v.label)).toEqual(["All", "To review", "Split", "Not linked", "To sort"]);
    for (const v of views) expect(v.label).not.toMatch(/\$X/);
  });
});

test("P28 Categories' back link goes where you came from, and only to Tab's own pages", async () => {
  const { categoriesBack, categoriesHref } = await import("./views");
  expect(categoriesHref("/activity/abc-123")).toBe("/accounts/categories?back=%2Factivity%2Fabc-123");
  expect(categoriesBack("/")).toEqual({ href: "/", label: "Home" });
  expect(categoriesBack("/activity/abc-123")).toEqual({ href: "/activity/abc-123", label: "Back" });
  expect(categoriesBack("/review")).toEqual({ href: "/review", label: "Back" });
  // Y12: Insights' Edit categories comes back to the month it showed.
  expect(categoriesBack("/insights?p=month&from=2026-11-01")).toEqual({ href: "/insights?p=month&from=2026-11-01", label: "Insights" });
  expect(categoriesBack("/insights")).toEqual({ href: "/insights", label: "Insights" });
  // The laptop's sidebar: whichever screen you were on, named, with its own query.
  expect(categoriesBack("/?p=year&from=2026-01-01")).toEqual({ href: "/?p=year&from=2026-01-01", label: "Home" });
  expect(categoriesBack("/activity?category=food&counts=yourSpend")).toEqual({ href: "/activity?category=food&counts=yourSpend", label: "Activity" });
  expect(categoriesBack("/people/abc-123")).toEqual({ href: "/people/abc-123", label: "People" });
  // A Square merchant's place, as URLSearchParams writes it ("*" unencoded).
  expect(categoriesBack("/activity?place=sq+*blue+bottle&counts=yourSpend")).toEqual({ href: "/activity?place=sq+*blue+bottle&counts=yourSpend", label: "Activity" });
  for (const elsewhere of [undefined, "//evil.example", "https://evil.example", "/activity/../x", "/accounts", "/insights/../x", "/insights?x=//evil.example", "/people/../accounts", "/?x=https://evil.example"]) {
    expect(categoriesBack(elsewhere)).toEqual({ href: "/accounts", label: "Accounts" });
  }
});

test("R12 the Filters count leaves out the dates: a Home link's period is the list's frame, not a filter you added", async () => {
  const { activeFilterCount } = await import("./views");
  expect(activeFilterCount({ ...noFilters, from: "2026-12-01", to: "2026-12-31" })).toBe(0);
  expect(activeFilterCount({ ...noFilters, from: "2026-12-01", to: "2026-12-31", category: "c1" })).toBe(1);
});

describe("T4 who a row is about", () => {
  const state = (people: { id: string; name: string }[], settlements: unknown[] = []) =>
    ({ ledger: { people, settlements } }) as unknown as Parameters<typeof shortName>[0];
  const people = [
    { id: "alex", name: "Alex Chen" },
    { id: "sam", name: "Sam Park" },
    { id: "alex2", name: "alex Kim" },
  ];
  test("a first name, unless someone else has it too", () => {
    expect(shortName(state(people), "sam")).toBe("Sam");
    expect(shortName(state(people), "alex")).toBe("Alex Chen");
    expect(shortName(state(people.slice(0, 2)), "alex")).toBe("Alex");
  });
  test("the people in its shares, and whose shares a payment pays back, never you", () => {
    const row = { id: "tacos" } as never;
    const split = { row, labels: { shares: [{ person: "me" }, { person: "sam" }, { person: "alex" }] } } as never;
    expect(peopleOn(state(people), split)).toEqual(["sam", "alex"]);
    const venmo = { row: { id: "venmo" }, labels: { shares: [] } } as never;
    expect(peopleOn(state(people, [{ kind: "link", paymentRowId: "venmo", share: { rowId: "tacos", person: "alex" } }]), venmo)).toEqual(["alex"]);
  });
});

test("T5 rows by month, newest first, as the list gives them", () => {
  const rows = ["2027-01-02", "2026-12-31", "2026-12-01", "2025-03-04"].map((date) => ({ date })) as never[];
  expect(byMonth(rows).map((m) => [m.month, m.rows.length])).toEqual([
    ["2027-01", 1],
    ["2026-12", 2],
    ["2025-03", 1],
  ]);
});

describe("T16 J and K by amount", () => {
  const v = (id: string, date: string, amount: number) => ({ date, row: { id, postedDate: date, name: id, amount } }) as never;
  const [big, mid, small] = [v("big", "2026-12-01", -9000), v("mid", "2026-12-20", 5000), v("small", "2026-12-30", -100)];
  test("biggest first, whichever way the money went; a tie goes newest first", () => {
    const tie = v("tie", "2026-12-25", -5000);
    expect([small, mid, big, tie].sort(biggestFirst).map((x: { row: { id: string } }) => x.row.id)).toEqual(["big", "tie", "mid", "small"]);
  });
  test("a picked row gone from the list is placed by the list's own order", () => {
    // "mid" left the list: by amount it sat between big and small, so J is small and K is big.
    expect(stepFrom([big, small], placeOf(mid), "j", biggestFirst)).toBe(1);
    expect(stepFrom([big, small], placeOf(mid), "k", biggestFirst)).toBe(0);
  });
});

describe("T6 J and K beside the list", () => {
  const v = (id: string, date: string) => ({ date, row: { id, postedDate: date, name: id, amount: -100 } }) as never;
  const [n, a, b, c, d] = [v("n", "2026-12-30"), v("a", "2026-12-20"), v("b", "2026-12-15"), v("c", "2026-12-10"), v("d", "2026-12-05")];
  test("one row on from the picked one; nothing past either end", () => {
    expect(stepFrom([a, b, c], b, "j")).toBe(2);
    expect(stepFrom([a, b, c], b, "k")).toBe(0);
    expect(stepFrom([a, b, c], c, "j")).toBe(-1);
    expect(stepFrom([a, b, c], a, "k")).toBe(-1);
    expect(stepFrom([a, b], undefined, "j")).toBe(0);
    expect(stepFrom([a, b], undefined, "k")).toBe(-1);
    expect(stepFrom([], a, "j")).toBe(-1);
  });
  test("a picked row an edit took out goes on from where it would sort now, whatever arrived above it since", () => {
    // C was third; N arrived on top; an edit took C out: J is D (below it), K is B (above it).
    expect(stepFrom([n, a, b, d], c, "j")).toBe(3);
    expect(stepFrom([n, a, b, d], c, "k")).toBe(2);
    // The top row taken out: K has nowhere to go; the bottom one: J hasn't.
    expect(stepFrom([b, c], a, "k")).toBe(-1);
    expect(stepFrom([a, b], c, "j")).toBe(-1);
  });
});

test("T6 a picked row that's gone altogether (deleted) is placed by the place kept for it", () => {
  const v = (id: string, date: string) => ({ date, row: { id, postedDate: date, name: id } }) as never;
  const [a, c] = [v("a", "2026-12-12"), v("c", "2026-12-10")];
  expect(stepFrom([a, c], placeOf(v("b", "2026-12-11")), "j")).toBe(1);
  expect(stepFrom([a, c], placeOf(v("b", "2026-12-11")), "k")).toBe(0);
});

test("N14 the hidden side of a pair kept for a pending charge the bank dropped says it waits, never that the money counts there", () => {
  const row = (id: string, accountId: string, extra: object) => ({ id, accountId, amount: -8200, currency: "USD", name: id, postedDate: "2026-12-20", pending: false, bankCategoryId: null, ...extra });
  const chase = row("c-82", "chk", {});
  const venmo = row("v-82-p", "venmo", { pending: true, removed: true, party: "Sam Park" });
  const state = {
    ledger: { rows: [chase, venmo], labels: {}, people: [], startingBalances: [], settlements: [] },
    accounts: [{ id: "chk", name: "Chase Checking", mask: null, kind: "checking" }, { id: "venmo", name: "Venmo", mask: null, kind: "venmo" }],
    categories: [],
    pairs: { "c-82": "v-82-p" },
  } as unknown as Parameters<typeof rowView>[0]["state"];
  const view = rowView({ state }, { row: chase, labels: { type: "Transfer", categoryId: null, mode: "even", shares: [] }, reviewed: true, left: null } as unknown as Parameters<typeof rowView>[1]);
  expect(view.sameAs).toEqual({ where: "Venmo", amount: -8200, counts: false, waiting: true });
  expect(badgesOf(view)).toContainEqual({ kind: "sameMoney", text: "waiting to post" });
});

test("D15 a row counted here and on another until you answer carries the one mark, and loses it once answered", () => {
  const row = { id: "v", accountId: "venmo", amount: -8200, currency: "USD", name: "Payment to Alex Chen", postedDate: "2026-12-12", pending: false, bankCategoryId: null };
  const state = { accounts: [], categories: [], pairs: {}, ledger: { rows: [row], people: [] } } as unknown as Parameters<typeof rowView>[0]["state"];
  const saved = (countsTwice: boolean) =>
    rowView({ state }, { row, labels: { type: "Spending", categoryId: null, mode: "even", shares: [{ person: ME, amount: -8200 }] }, reviewed: false, left: null, countsTwice } as unknown as Parameters<typeof rowView>[1]);
  expect(badgesOf(saved(true))).toContainEqual({ kind: "countsTwice" });
  expect(badgesOf(saved(false))).not.toContainEqual({ kind: "countsTwice" });
});
