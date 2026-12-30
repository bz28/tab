import { describe, expect, test } from "vitest";

import type { HistoryEntry } from "@/lib/server/labels/write-path";

import { bankWords, filtersFrom, filtersToQuery, isUndone, linkOffer, noFilters, typesFor, views } from "./views";

const entry = (id: string, undoes?: string): HistoryEntry => ({
  id,
  at: "2026-12-28T22:00:00.000Z",
  who: "user",
  what: "Type",
  before: "Spending",
  after: "Transfer",
  patches: [],
  rows: ["r"],
  ...(undoes ? { undoes } : {}),
});

describe("filters live in the address bar", () => {
  test("they read back the same, and junk is ignored", () => {
    const filters = { ...noFilters, view: "review" as const, q: "tacos", type: "Spending" as const, from: "2026-12-01" };
    expect(filtersFrom(new URLSearchParams(filtersToQuery(filters)))).toEqual(filters);
    expect(filtersFrom(new URLSearchParams("view=nope&type=Bogus&from=yesterday"))).toEqual(noFilters);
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
  expect(typesFor({ ...row, amount: 100 })).toEqual(["Income", "Payback", "Transfer"]);
});

test("the bank's category words read like a person wrote them", () => {
  expect(bankWords("FOOD_AND_DRINK")).toBe("Food and drink");
  expect(bankWords("ENTERTAINMENT")).toBe("Entertainment");
});

describe("what a row's links section offers for money in", () => {
  const view = (fields: { removed?: boolean; type?: "Payback" | "Income" | "Refund" | "Transfer"; amount?: number; pairedWith?: string | null }) =>
    ({
      row: { id: "r", amount: fields.amount ?? 2500, removed: fields.removed ?? false },
      labels: { type: fields.type ?? "Payback" },
      pairedWith: fields.pairedWith ?? null,
    }) as unknown as Parameters<typeof linkOffer>[0];

  test("a payback or income can be linked", () => {
    expect(linkOffer(view({}))).toEqual({ linkable: true, left: "link" });
    expect(linkOffer(view({ type: "Income" }))).toEqual({ linkable: true, left: "link" });
  });
  test("a payment the bank removed says so, and offers no link", () => {
    expect(linkOffer(view({ removed: true }))).toEqual({ linkable: false, left: "removed" });
  });
  test("a refund, a transfer, money out or a paired row can't take links", () => {
    for (const v of [view({ type: "Refund" }), view({ type: "Transfer" }), view({ amount: -2500 }), view({ pairedWith: "x" })]) {
      expect(linkOffer(v)).toEqual({ linkable: false, left: "waiting" });
    }
  });
});

describe("the Activity chips say real things", () => {
  test("no chip shows a glossary placeholder: the money-in view is called Not linked", () => {
    expect(views.map((v) => v.label)).toEqual(["All", "To review", "Transfers", "Not linked"]);
    for (const v of views) expect(v.label).not.toMatch(/\$X/);
  });
});
