import { ME, NEW_YORK, owedToYou, totals, type Ledger } from "@tab/ledger";
import { describe, expect, test } from "vitest";

import { applyChange } from "./apply";
import { countsTwice, pairChecks, pairQuestions, twicePairs } from "./pair-check";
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

/**
 * D15 Keep paired on a pair the sync hasn't turned around yet (its counted side dropped before that rule): the split
 * moves to the side still here in the same change, and it counts as the dropped one did, never as a transfer.
 */
describe("D15 Keep paired turns a pair around that the sync hasn't", () => {
  const base = (chaseDetail?: string): TabState =>
    ({
      startDate: "2026-12-01",
      ledger: {
        rows: [
          { id: "chase", accountId: "chk", amount: -8200, currency: "USD", name: "Online payment", postedDate: "2026-12-12", pending: false, bankCategoryId: null, bankCategory: "TRANSFER_OUT", ...(chaseDetail ? { bankDetail: chaseDetail } : {}), beforeTab: false },
          { id: "venmo", accountId: "ven", amount: -8200, currency: "USD", name: "Venmo", postedDate: "2026-12-11", pending: true, removed: true, removedAt: "2026-12-14T14:00:00.000Z", bankCategoryId: null, bankCategory: null, beforeTab: false },
        ],
        labels: {
          chase: { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -8200 }] },
          venmo: { type: "Spending", categoryId: null, mode: "even", shares: [{ person: ME, amount: -4100 }, { person: "alex", amount: -4100 }] },
        },
        people: [{ id: "alex", name: "Alex Chen" }],
        startingBalances: [],
        settlements: [],
        senderNames: [],
      },
      accounts: [],
      categories: [],
      bankMap: {},
      landed: {},
      reviewed: { venmo: true },
      notes: {},
      pairs: { chase: "venmo" },
      apart: {},
      pairKept: {},
      pairedOver: {},
      ties: {},
      loose: {},
      settledAt: {},
      cashPayments: [],
    }) as unknown as TabState;
  const keep = { kind: "keepPair" as const, hiddenRowId: "chase", amounts: { hidden: -8200, counted: -8200 } };
  const ctx = { who: "user" as const, at: "2026-12-31T12:00:00.000Z", newId: () => "x" };

  for (const detail of [undefined, "TRANSFER_OUT_SAVINGS"]) {
    test(`D15 the split moves to the Chase row, which counts as the Venmo did${detail ? " (the bank files it as savings)" : ""}`, () => {
      const out = applyChange(base(detail), keep, ctx);
      if (!out.ok) throw new Error(out.error);
      const { ledger, pairs, pairKept } = out.state;
      expect(pairs).toEqual({ venmo: "chase" });
      expect(pairKept).toEqual({ venmo: { hidden: -8200, counted: -8200, dropped: true } });
      expect(ledger.labels["chase"]).toMatchObject({ type: "Spending", shares: [{ person: ME, amount: -4100 }, { person: "alex", amount: -4100 }] });
      expect(ledger.labels["venmo"]?.type).toBe("Transfer");
      expect(owedToYou(ledger).byPerson["alex"]).toBe(4100);
    });
  }

  test("D15 Keep paired on a dropped side that was a transfer itself: kept, and no number moves", () => {
    const state = base();
    const transfer = { ...state, ledger: { ...state.ledger, labels: { ...state.ledger.labels, venmo: { type: "Transfer" as const, categoryId: null, mode: "even" as const, shares: [{ person: ME, amount: -8200 }] } } } };
    const totalPaid = (s: TabState) => totals(s.ledger as Ledger, { tz: NEW_YORK }).totalPaid;
    expect(totalPaid(transfer)).toBe(0);
    const out = applyChange(transfer, keep, ctx);
    if (!out.ok) throw new Error(out.error);
    expect(out.state.pairKept).toEqual({ venmo: { hidden: -8200, counted: -8200, dropped: true } });
    expect(totalPaid(out.state)).toBe(0);
  });

  test("D15 Keep paired marks nothing reviewed: turned by the sync first or in the same change, who it was for is still asked", () => {
    const unchecked = { ...base(), reviewed: {} };
    const direct = applyChange(unchecked, keep, ctx);
    if (!direct.ok) throw new Error(direct.error);
    const turned = applyChange(unchecked, { kind: "turnPair", hiddenRowId: "chase" }, { ...ctx, who: "sync" });
    if (!turned.ok) throw new Error(turned.error);
    const after = applyChange(turned.state, { kind: "keepPair", hiddenRowId: "venmo", amounts: { hidden: -8200, counted: -8200 }, askedOn: "chase" }, ctx);
    if (!after.ok) throw new Error(after.error);
    expect(direct.state.reviewed).toEqual({});
    expect(after.state.reviewed).toEqual({});
  });

  test("D15 the sync's turn is refused when the side still here has a refund of its own: it waits, and the week's card asks", () => {
    const state = base();
    const refund = { id: "ref", accountId: "chk", amount: 1000, currency: "USD", name: "Refund", postedDate: "2026-12-13", pending: false, bankCategoryId: null, bankCategory: null, beforeTab: false };
    const withRefund = {
      ...state,
      ledger: { ...state.ledger, rows: [...state.ledger.rows, refund], labels: { ...state.ledger.labels, ref: { type: "Refund" as const, categoryId: null, mode: "even" as const, shares: [{ person: ME, amount: 1000 }], refundOf: "chase" } } },
    } as unknown as TabState;
    const turned = applyChange(withRefund, { kind: "turnPair", hiddenRowId: "chase" }, { ...ctx, who: "sync" });
    expect(turned).toEqual({ ok: false, error: "Online payment has links or refunds of its own, so Venmo's split can't move to it: pick Not the same money" });
    expect(Object.keys(pairChecks(withRefund, "2026-12-21T14:00:00.000Z"))).toEqual(["chase"]);
  });

  test("D15 picking the posted row the dropped one became counts it once, the pair turned or not: $82.00 paid, $41.00 yours, Alex $41.00", () => {
    const posted = { id: "post", accountId: "ven", amount: -8200, currency: "USD", name: "Venmo", postedDate: "2026-12-12", pending: false, bankCategoryId: null, bankCategory: null, beforeTab: false };
    const open = { ...base(), ledger: { ...base().ledger, rows: [...base().ledger.rows, posted] } } as unknown as TabState;
    const turned = applyChange(open, { kind: "turnPair", hiddenRowId: "chase" }, { ...ctx, who: "sync" });
    if (!turned.ok) throw new Error(turned.error);
    // Not turned (the sync refused, or before it ran), the Chase row is hidden and nothing is marked; turned, both are.
    expect(countsTwice(open, { post: ["venmo"] })).toEqual(new Set());
    expect(countsTwice(turned.state, { post: ["venmo"] })).toEqual(new Set(["post", "chase"]));
    for (const state of [open, turned.state]) {
      const picked = applyChange(state, { kind: "carryOver", fromRowId: "venmo", toRowId: "post" }, ctx);
      if (!picked.ok) throw new Error(picked.error);
      const { ledger, pairs } = picked.state;
      const counted = { ...ledger, rows: ledger.rows.filter((r) => !(r.id in pairs)) } as Ledger;
      const t = totals(counted, { tz: NEW_YORK });
      expect([t.totalPaid, t.yourSpend, owedToYou(ledger).byPerson["alex"]]).toEqual([8200, 4100, 4100]);
      expect(Object.values(pairs)).toHaveLength(1);
      expect(countsTwice(picked.state, {})).toEqual(new Set());
    }
  });

  test("D15 the pairs a pick counts twice with: a turned pair's side still here; none when both sides were dropped", () => {
    const open = base();
    const turned = applyChange(open, { kind: "turnPair", hiddenRowId: "chase" }, { ...ctx, who: "sync" });
    if (!turned.ok) throw new Error(turned.error);
    expect(twicePairs(turned.state, { post: ["venmo"] })).toEqual({ post: [{ pending: "venmo", live: "chase" }] });
    const bothGone = {
      ...turned.state,
      ledger: { ...turned.state.ledger, rows: turned.state.ledger.rows.map((r) => (r.id === "chase" ? { ...r, pending: true, removed: true } : r)) },
    } as TabState;
    expect(twicePairs(bothGone, { post: ["venmo"] })).toEqual({});
    expect(countsTwice(bothGone, { post: ["venmo"] })).toEqual(new Set());
  });
});
