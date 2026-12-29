import { expect, test } from "vitest";

import { datePresets } from "./filters-sheet";

test("date presets follow the newest row, across a new year", () => {
  expect(datePresets("2027-01-02").map((p) => [p.label, p.from, p.to])).toEqual([
    ["All time", null, null],
    ["January", "2027-01-01", "2027-01-31"],
    ["December", "2026-12-01", "2026-12-31"],
  ]);
  expect(datePresets("2028-03-15")[2]).toMatchObject({ label: "February", to: "2028-02-29" });
  expect(datePresets(undefined)).toHaveLength(1);
});
