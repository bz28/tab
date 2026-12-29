import { describe, expect, test } from "vitest";

import { matches, matchPending, type MatchRow } from "./pending-match";

const pending: MatchRow = { id: "p", accountId: "card", merchant: "Lilia", day: "2026-12-18", amountCents: -4000 };
const posted = (o: Partial<MatchRow> = {}): MatchRow => ({ id: "q", accountId: "card", merchant: "Lilia", day: "2026-12-20", amountCents: -4800, ...o });

describe("E3 the fixed rule: same account, same merchant, within 5 days, pending to +35%", () => {
  test("E3 the edges of the rule", () => {
    expect(matches(pending, posted())).toBe(true);
    expect(matches(pending, posted({ amountCents: -4000 }))).toBe(true);
    expect(matches(pending, posted({ amountCents: -5400 }))).toBe(true); // exactly +35%
    expect(matches(pending, posted({ amountCents: -5401 }))).toBe(false);
    expect(matches(pending, posted({ amountCents: -3999 }))).toBe(false);
    expect(matches(pending, posted({ amountCents: 4800 }))).toBe(false);
    expect(matches(pending, posted({ day: "2026-12-23" }))).toBe(true);
    expect(matches(pending, posted({ day: "2026-12-24" }))).toBe(false);
    expect(matches(pending, posted({ day: "2026-12-17" }))).toBe(false);
    expect(matches(pending, posted({ accountId: "checking" }))).toBe(false);
    expect(matches(pending, posted({ merchant: " lilia " }))).toBe(true);
    expect(matches(pending, posted({ merchant: "Carbone" }))).toBe(false);
    expect(matches({ ...pending, merchant: null }, posted({ merchant: null }))).toBe(false);
  });

  test("E3 exactly one match is paired", () => {
    const { paired, ask } = matchPending([pending], [posted()]);
    expect([...paired]).toEqual([["q", "p"]]);
    expect(ask.size).toBe(0);
  });

  test("E4 two pending rows could be it: you pick", () => {
    const { paired, ask } = matchPending([pending, { ...pending, id: "p2" }], [posted()]);
    expect(paired.size).toBe(0);
    expect([...ask]).toEqual([["q", ["p", "p2"]]]);
  });

  test("E4 two posted rows could be the same pending row: neither is guessed", () => {
    const { paired, ask } = matchPending([pending], [posted(), posted({ id: "q2" })]);
    expect(paired.size).toBe(0);
    expect([...ask.keys()]).toEqual(["q", "q2"]);
  });
});
