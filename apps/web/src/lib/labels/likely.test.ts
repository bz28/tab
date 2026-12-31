import { describe, expect, test } from "vitest";

import { likelyCategories } from "./likely";

describe("W2 the picker's likely categories", () => {
  const r = (id: string, day: string, bank: string | null, name = "Amazon") =>
    ({ id, accountId: "sapphire", amount: -2000, currency: "USD", name, postedDate: day, pending: false, bankCategoryId: bank }) as const;
  const cat = (id: string, archived = false) => ({ id, name: id, parentId: null, color: "gray" as const, archived });
  const labeled = (categoryId: string) => ({ type: "Spending" as const, categoryId, mode: "even" as const, shares: [{ person: "me", amount: -2000 }] });
  const state = (rows: ReturnType<typeof r>[], labels: Record<string, ReturnType<typeof labeled>>, categories = ["shopping", "gifts", "home", "old"].map((c) => cat(c, c === "old"))) =>
    ({ ledger: { rows, labels, people: [], startingBalances: [], settlements: [] }, categories }) as unknown as Parameters<typeof likelyCategories>[0];

  test("W2 the bank's guess, then this merchant's last two categories, newest first, each once; never an archived one or another merchant's", () => {
    const rows = [r("a", "2026-11-01", "shopping"), r("b", "2026-11-20", "shopping"), r("c", "2026-12-01", "shopping"), r("d", "2026-12-05", "shopping"), r("x", "2026-12-06", "shopping", "Target"), r("new", "2026-12-28", "shopping", "AMAZON ")];
    const s = state(rows, { b: labeled("home"), c: labeled("gifts"), d: labeled("old"), x: labeled("home") });
    // Bank: Shopping. Amazon newest first: d (Old, archived: skipped), c Gifts, b Home, a Shopping.
    expect(likelyCategories(s, ["new"]).new).toEqual(["shopping", "gifts", "home"]);
    expect(likelyCategories(s, ["nope"])).toEqual({});
  });
});
