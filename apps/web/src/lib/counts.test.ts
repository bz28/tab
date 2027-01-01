import { describe, expect, it } from "vitest";

import { countOf, formatCount } from "./counts";

describe("T7 every count has thousands separators", () => {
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
