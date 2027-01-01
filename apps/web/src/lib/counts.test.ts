import { describe, expect, it } from "vitest";

import { countOf, formatCount } from "./counts";

describe("T9 every count has thousands separators", () => {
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

describe("T9 no screen writes a count by hand", () => {
  it("every count goes through formatCount or countOf: no hand-built plural and no bare length or count written into words", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = new URL("..", import.meta.url).pathname;
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
      );
    // A number beside a noun picked by "=== 1": the shape a hand-built count takes ("2491 payments", no comma).
    const byHand = /\{?\$?\{?[\w.]+\}? \{?\$?\{?[\w.]+ === 1 \? "(payment|answer|month|card|row|category|person|day)s?" : "\w+"\}/;
    // A count written into words bare: a length, a count-named value or one of them plus one, interpolated (in a template
    // or in JSX) anywhere but a prop, never through formatCount or countOf ("Save ${going.length}", "Card {index + 1}").
    const bare = /(\$|[^=\w])\{[\w.]*(\.length|(?<![aA]c)count|Count|toDo|drafted|restored|payments|look|splits|minutes|more|made|mapped|index|left|daysAgo|days)( \+ 1)?\}/;
    const found = files(root)
      .filter((f) => !f.endsWith("lib/counts.ts"))
      .filter((f) => {
        const text = readFileSync(f, "utf8");
        return byHand.test(text) || bare.test(text);
      })
      .map((f) => f.slice(root.length));
    expect(found).toEqual([]);
  });
});
