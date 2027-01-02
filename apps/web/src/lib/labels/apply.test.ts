import { ME } from "@tab/ledger";
import { expect, test } from "vitest";

import { applyChange, undoEntry } from "./apply";
import type { TabState } from "./state";

/**
 * D15: undoing Tab's carry from a pending row to its posted row keeps exactly those two apart: the row it came from,
 * never another pending row the pair still names. Made-up rows.
 */
const row = (id: string, accountId: string, extra: object) => ({ id, accountId, amount: -8200, currency: "USD", name: id, postedDate: "2026-12-12", pending: false, bankCategoryId: null, bankCategory: null, beforeTab: false, ...extra });
const stateWith = (over: Partial<Record<keyof TabState, unknown>>): TabState =>
  ({
    startDate: "2026-12-01",
    ledger: {
      rows: [row("chaseP", "chk", { pending: true }), row("vP", "ven", { pending: true, removed: true }), row("v", "ven", {})],
      labels: { chaseP: { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -8200 }] } },
      people: [],
      startingBalances: [],
      settlements: [],
      senderNames: [],
    },
    accounts: [],
    categories: [],
    bankMap: {},
    landed: {},
    reviewed: {},
    notes: {},
    pairs: { chaseP: "vP" },
    apart: {},
    pairKept: {},
    ties: {},
    loose: {},
    settledAt: {},
    cashPayments: [],
    ...over,
  }) as unknown as TabState;
/** Tab's carry from `from` to `to`, then its Undo (as the write path runs it: Tab's entry, kind carryOver). */
const carryThenUndo = (state: TabState, from: string, to: string) => {
  const carried = applyChange(state, { kind: "carryOver", fromRowId: from, toRowId: to }, { who: "sync", at: "2026-12-13T12:00:00.000Z", newId: () => "x" });
  if (!carried.ok || !carried.entry) throw new Error(carried.ok ? "nothing carried" : carried.error);
  const undone = undoEntry(carried.state, carried.entry, true, "carryOver");
  if (!undone.ok) throw new Error(undone.error);
  return { carried: carried.state, undone: undone.state };
};

test("D15 undoing the carry of a pair's counted pending side keeps that row and the posted one apart, not the pending Chase side", () => {
  const state = stateWith({});
  const carried = applyChange(state, { kind: "carryOver", fromRowId: "vP", toRowId: "v" }, { who: "sync", at: "2026-12-13T12:00:00.000Z", newId: () => "x" });
  if (!carried.ok || !carried.entry) throw new Error(carried.ok ? "nothing carried" : carried.error);
  expect(carried.state.pairs).toEqual({ chaseP: "v" });
  const undone = undoEntry(carried.state, carried.entry, true, "carryOver");
  if (!undone.ok) throw new Error(undone.error);
  expect(undone.state.pairs).toEqual({ chaseP: "vP" });
  expect(undone.state.apart["vP"]).toEqual(["v"]);
  expect(undone.state.apart["chaseP"]).toBeUndefined();
});

test("D15 undoing the carry of a pending row with only a review mark keeps exactly those two apart", () => {
  const { undone } = carryThenUndo(stateWith({ pairs: {}, reviewed: { vP: true } }), "vP", "v");
  expect(undone.reviewed).toEqual({ vP: true });
  expect(undone.apart).toEqual({ vP: ["v"], v: ["vP"] });
});

test("D15 undoing the carry of a pair's hidden pending side keeps it apart from its posted row only, never from the pair's counted side", () => {
  const chase = { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -8200 }] };
  const state = stateWith({ pairs: { vP: "chase" }, ledger: { ...stateWith({}).ledger, rows: [row("chase", "chk", {}), row("vP", "ven", { pending: true, removed: true }), row("v", "ven", {})], labels: { vP: chase } } });
  const { carried, undone } = carryThenUndo(state, "vP", "v");
  expect(carried.pairs).toEqual({ v: "chase" });
  expect(undone.pairs).toEqual({ vP: "chase" });
  expect(undone.apart).toEqual({ vP: ["v"], v: ["vP"] });
});
