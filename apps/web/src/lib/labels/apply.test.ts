import { ME } from "@tab/ledger";
import { expect, test } from "vitest";

import { applyChange, undoEntry } from "./apply";
import type { TabState } from "./state";

/**
 * D15: undoing Tab's carry from a pending row to its posted row keeps exactly those two apart: the row it came from,
 * never another pending row the pair still names. Made-up rows.
 */
test("D15 undoing the carry of a pair's counted pending side keeps that row and the posted one apart, not the pending Chase side", () => {
  const row = (id: string, accountId: string, extra: object) => ({ id, accountId, amount: -8200, currency: "USD", name: id, postedDate: "2026-12-12", pending: false, bankCategoryId: null, bankCategory: null, beforeTab: false, ...extra });
  const state = {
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
  } as unknown as TabState;
  const carried = applyChange(state, { kind: "carryOver", fromRowId: "vP", toRowId: "v" }, { who: "sync", at: "2026-12-13T12:00:00.000Z", newId: () => "x" });
  if (!carried.ok || !carried.entry) throw new Error(carried.ok ? "nothing carried" : carried.error);
  expect(carried.state.pairs).toEqual({ chaseP: "v" });
  const undone = undoEntry(carried.state, carried.entry, true, "carryOver");
  if (!undone.ok) throw new Error(undone.error);
  expect(undone.state.pairs).toEqual({ chaseP: "vP" });
  expect(undone.state.apart["vP"]).toEqual(["v"]);
  expect(undone.state.apart["chaseP"]).toBeUndefined();
});
