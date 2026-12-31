import { expect, test } from "vitest";

import { shareLineStatus } from "./split-sheet";

test("P11 the Split sheet says how a share ended the way the row screen does: on me is never paid back", () => {
  const line = (settled: { kind: "link" | "cash" | "onMe"; amount: number }[], open = 0) =>
    ({ person: "alex", name: "Alex", amount: 4000, owed: 4000, open, settled }) as never;
  expect(shareLineStatus("alex", line([{ kind: "onMe", amount: 4000 }]))).toBe("on me");
  expect(shareLineStatus("alex", line([{ kind: "cash", amount: 4000 }]))).toBe("paid back");
  expect(shareLineStatus("alex", line([{ kind: "cash", amount: 2000 }, { kind: "onMe", amount: 2000 }]))).toBe("paid back $20.00 · $20.00 on me");
});
