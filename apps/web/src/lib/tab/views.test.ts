import { describe, expect, test } from "vitest";

import type { HistoryEntry } from "@/lib/server/labels/write-path";

import { bankWords, filtersFrom, filtersToQuery, isUndone, noFilters, typesFor } from "./views";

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
