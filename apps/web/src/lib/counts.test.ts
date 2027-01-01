import { describe, expect, it } from "vitest";

import { countOf, formatCount } from "./counts";

describe("T8 every count has thousands separators", () => {
  it("formats digits with commas", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(7)).toBe("7");
    expect(formatCount(2491)).toBe("2,491");
    expect(formatCount(1_234_567)).toBe("1,234,567");
  });
  it("says the noun that fits", () => {
    expect(countOf(1, "payment")).toBe("1 payment");
    expect(countOf(2491, "payment")).toBe("2,491 payments");
    expect(countOf(0, "payment")).toBe("0 payments");
    expect(countOf(1200, "category", "categories")).toBe("1,200 categories");
  });
});

describe("T8 no screen writes a count by hand", () => {
  it("every count with its noun goes through countOf: no \"n === 1 ? 'payment' : 'payments'\" left in the app", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = new URL("..", import.meta.url).pathname;
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
      );
    // A number beside a noun picked by "=== 1": the shape a hand-built count takes ("2491 payments", no comma).
    const byHand = /\{?\$?\{?[\w.]+\}? \{?\$?\{?[\w.]+ === 1 \? "(payment|answer|month|card|row|category|person)s?" : "\w+"\}/;
    const found = files(root).filter((f) => byHand.test(readFileSync(f, "utf8"))).map((f) => f.slice(root.length));
    expect(found).toEqual([]);
  });
});
