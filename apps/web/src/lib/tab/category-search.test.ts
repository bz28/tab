import { describe, expect, test } from "vitest";

import type { Category } from "@/lib/labels/state";

import { categorySearch } from "./category-search";

const cat = (id: string, name: string, extra: Partial<Category> = {}): Category => ({ id, name, parentId: null, color: "gray", archived: false, ...extra });
const food = cat("food", "Food & drink");
const all = [cat("air", "Air travel"), cat("bars", "Bars", { archived: true }), food, cat("coffee", "Coffee", { parentId: "food" }), cat("gifts", "Gifts"), cat("sports", "Sports bars"), cat("travel", "Travel")];
const startsOn = (needle: string, suggested: string[] = []) => {
  const s = categorySearch(all, needle, suggested);
  const line = s.lines[s.start];
  return line && "category" in line ? line.category.name : line?.kind;
};

describe("W1 the category search: Enter starts on what you meant", () => {
  test("W1 'gift' with Gifts listed starts on Gifts, and Create is its own line after it", () => {
    expect(startsOn("gift")).toBe("Gifts");
    expect(categorySearch(all, "gift", []).lines.map((l) => l.kind)).toEqual(["category", "create"]);
  });

  test("W1 a subcategory's parent shown for it is context, never where Enter starts or a key stops", () => {
    const s = categorySearch(all, "coffee", []);
    expect(s.lines.map((l) => [l.kind, "category" in l ? l.category.name : ""])).toEqual([
      ["context", "Food & drink"],
      ["category", "Coffee"],
    ]);
    expect(startsOn("coffee")).toBe("Coffee");
    expect(s.choices).toEqual([1]);
  });

  test("W1 the exact name wins over an earlier match A–Z: 'travel' is Travel, not Air travel; 'bars' brings Bars back, not Sports bars", () => {
    expect(startsOn("travel")).toBe("Travel");
    expect(startsOn("bars")).toBe("bringBack");
    // Nothing matches: Create is the start.
    expect(startsOn("pet stuff")).toBe("create");
  });

  test("W2 nothing typed: Suggested first, where Enter starts, then everything A–Z, then No category", () => {
    const s = categorySearch(all, "", ["gifts"]);
    expect(s.lines[0]?.key).toBe("likely:gifts");
    expect(startsOn("", ["gifts"])).toBe("Gifts");
    expect(s.lines.at(-1)?.kind).toBe("none");
    // Typing hides Suggested.
    expect(categorySearch(all, "g", ["gifts"]).lines.some((l) => l.key.startsWith("likely:"))).toBe(false);
  });
});
