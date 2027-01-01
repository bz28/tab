import { UNCATEGORIZED } from "@tab/ledger";
import { expect, test } from "vitest";

import { activityHref, changeWords, lineFilters, moveWords, percentWords } from "./insights";
import { periodAround } from "./period";

test("Y13 a change in words: more, less, same, new; the lead always as an amount; a percent in tenths", () => {
  expect(changeWords({ now: 61_240, before: 72_485, change: -11_245 })).toBe("$112.45 less");
  expect(changeWords({ now: 257_842, before: 255_618, change: 2_224 })).toBe("$22.24 more");
  expect(changeWords({ now: 18_500, before: 18_500, change: 0 })).toBe("same");
  expect(changeWords({ now: 4_218, before: 0, change: 4_218 })).toBe("new");
  // Money that was there and is gone is "less", never "new".
  expect(changeWords({ now: 0, before: 48_620, change: -48_620 })).toBe("$486.20 less");
  expect(moveWords(4_218)).toBe("$42.18 more");
  expect(percentWords(616)).toBe("61.6%");
  expect(percentWords(2)).toBe("0.2%");
  expect(percentWords(-15)).toBe("−1.5%");
});

test("Y13 what each line opens: a category with its subcategories, its own payments only, or No category", () => {
  const december = periodAround("month", "2026-12-15");
  expect(activityHref(december, lineFilters({ key: "food" }))).toBe("/activity?category=food&from=2026-12-01&to=2026-12-31&counts=yourSpend");
  expect(activityHref(december, lineFilters({ key: "food", own: true }))).toBe("/activity?category=food&from=2026-12-01&to=2026-12-31&counts=yourSpend&own=1");
  expect(activityHref(december, lineFilters({ key: UNCATEGORIZED }))).toBe(`/activity?from=2026-12-01&to=2026-12-31&counts=yourSpend&groups=${UNCATEGORIZED}`);
  expect(activityHref(december, { place: "blue bottle coffee" })).toBe("/activity?from=2026-12-01&to=2026-12-31&counts=yourSpend&place=blue+bottle+coffee");
});
