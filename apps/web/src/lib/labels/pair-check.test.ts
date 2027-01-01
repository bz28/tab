import type { Ledger } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import { pairChecks, pairQuestions } from "./pair-check";
import type { TabState } from "./state";

/**
 * D15: a pair you made on a pending row the bank dropped waits a week for its posted row, then the side still here
 * asks. Worked out on every read from the drop's time; only your answer is stored. Made-up rows.
 */
describe("D15 when a pair whose pending side never went through asks", () => {
  const DROPPED = "2026-12-20T14:00:00.000Z";
  const row = (id: string, extra: object) => ({ id, accountId: "chk", amount: -3200, currency: "USD", name: id, postedDate: "2026-12-19", pending: false, bankCategoryId: null, ...extra });
  const ledger = (chase: object, venmo: object = {}): Ledger => ({
    rows: [row("chase", chase), row("venmo", venmo)] as Ledger["rows"],
    labels: {},
    people: [],
    startingBalances: [],
    settlements: [],
  });
  const state = (l: Ledger, pairKept: TabState["pairKept"] = {}) => ({ ledger: l, pairs: { chase: "venmo" }, pairKept }) as unknown as TabState;
  const dropped = state(ledger({ pending: true, removed: true, removedAt: DROPPED }));

  test("D15 asked on the side still here exactly 7 days after the drop, not a minute before", () => {
    expect(pairChecks(dropped, "2026-12-27T13:59:00.000Z")).toEqual({});
    expect(pairChecks(dropped, "2026-12-27T14:00:00.000Z")).toEqual({ venmo: { hiddenRowId: "chase", hidden: -3200, counted: -3200, dropped: { rowId: "chase", at: DROPPED } } });
    // The question is open from the drop on: an answer sent before it shows stands.
    expect(Object.keys(pairQuestions(dropped))).toEqual(["venmo"]);
  });

  test("D15 only a pending side waits: a posted row the bank took back, both sides gone, or kept already never ask", () => {
    const late = "2027-01-15T00:00:00.000Z";
    expect(pairChecks(state(ledger({ pending: false, removed: true, removedAt: DROPPED })), late)).toEqual({});
    expect(pairChecks(state(ledger({ pending: true, removed: true, removedAt: DROPPED }, { pending: true, removed: true, removedAt: DROPPED })), late)).toEqual({});
    expect(pairChecks(state(dropped.ledger, { chase: { hidden: -3200, counted: -3200, dropped: true } }), late)).toEqual({});
    // Kept at amounts alone (D14's answer) isn't an answer to this question.
    expect(Object.keys(pairChecks(state(dropped.ledger, { chase: { hidden: -3200, counted: -3200 } }), late))).toEqual(["venmo"]);
  });

  test("D15 the counted side dropped: asked on the hidden row, the one still here", () => {
    const s = state(ledger({}, { pending: true, removed: true, removedAt: DROPPED }));
    expect(pairChecks(s, "2027-01-15T00:00:00.000Z")).toEqual({ chase: { hiddenRowId: "chase", hidden: -3200, counted: -3200, dropped: { rowId: "venmo", at: DROPPED } } });
  });
});
