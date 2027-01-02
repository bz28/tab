import { ME } from "@tab/ledger";
import { expect, test } from "vitest";

import { applyChange, canUndo, undoEntry, undoHeldBack } from "./apply";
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
    pairedOver: {},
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
  // Put back on its dropped counted side, the pair turns around at once, so the money never counts nowhere.
  expect(undone.state.pairs).toEqual({ vP: "chaseP" });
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

/** A pending Venmo split with Alex counts, the Chase row that funded it hidden behind it; then Venmo dropped it. */
const splitDropped = () =>
  stateWith({
    pairs: { chase: "vP" },
    reviewed: { vP: true },
    ledger: {
      ...stateWith({}).ledger,
      rows: [row("chase", "chk", {}), row("vP", "ven", { pending: true, removed: true, removedAt: "2026-12-13T12:00:00.000Z" })],
      labels: {
        chase: { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -8200 }] },
        vP: { type: "Spending", categoryId: null, mode: "even", shares: [{ person: ME, amount: -4100 }, { person: "alex", amount: -4100 }] },
      },
      people: [{ id: "alex", name: "Alex Chen" }],
    },
  });
const at = { at: "2026-12-14T12:00:00.000Z", newId: () => "x" };

test("D15 undoing the sync's Counts instead never leaves the money counting nowhere: refused, in words, nothing kept apart", () => {
  const turned = applyChange(splitDropped(), { kind: "turnPair", hiddenRowId: "chase" }, { ...at, who: "sync" });
  if (!turned.ok || !turned.entry) throw new Error(turned.ok ? "nothing turned" : turned.error);
  expect(undoEntry(turned.state, turned.entry, true, "turnPair")).toEqual({ ok: false, error: "chase would count the money nowhere: pick Not the same money to unpair it" });
  expect(canUndo(turned.state, { ...turned.entry, madeByTab: true, kind: "turnPair" })).toBe(false);
  expect(turned.state.apart).toEqual({});
});

test("D15 undoing a Keep paired that turned the pair around is refused the same way", () => {
  const kept = applyChange(splitDropped(), { kind: "keepPair", hiddenRowId: "chase", amounts: { hidden: -8200, counted: -8200 } }, { ...at, who: "user" });
  if (!kept.ok || !kept.entry) throw new Error(kept.ok ? "nothing kept" : kept.error);
  expect(kept.state.pairs).toEqual({ vP: "chase" });
  expect(undoEntry(kept.state, kept.entry, false, "keepPair")).toMatchObject({ ok: false });
});

test("D15 History offers Undo on the sync's carry of a pair's counted pending side, as Undo does it", () => {
  const carried = applyChange(stateWith({}), { kind: "carryOver", fromRowId: "vP", toRowId: "v" }, { who: "sync", at: "2026-12-13T12:00:00.000Z", newId: () => "x" });
  if (!carried.ok || !carried.entry) throw new Error(carried.ok ? "nothing carried" : carried.error);
  const of = { ...carried.entry, madeByTab: true, kind: "carryOver" };
  expect(canUndo(carried.state, of)).toBe(true);
  expect(undoHeldBack(carried.state, of)).toBeNull();
});

test("D15 undoing a carry turns around only the pair it put back: another waiting pair is left as it is, and the redo works", () => {
  const base = stateWith({});
  const other = {
    ...base,
    ledger: {
      ...base.ledger,
      rows: [...base.ledger.rows, row("chase2", "chk", {}), row("w", "ven", { pending: true, removed: true })],
      labels: { ...base.ledger.labels, chase2: { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -8200 }] } },
    },
    pairs: { ...base.pairs, chase2: "w" },
  } as unknown as TabState;
  const carried = applyChange(other, { kind: "carryOver", fromRowId: "vP", toRowId: "v" }, { who: "sync", at: "2026-12-13T12:00:00.000Z", newId: () => "x" });
  if (!carried.ok || !carried.entry) throw new Error(carried.ok ? "nothing carried" : carried.error);
  const undone = undoEntry(carried.state, carried.entry, true, "carryOver");
  if (!undone.ok || !undone.entry) throw new Error(undone.ok ? "nothing undone" : undone.error);
  expect(undone.state.pairs).toEqual({ vP: "chaseP", chase2: "w" });
  const redone = undoEntry(undone.state, undone.entry, false, "undo");
  expect(redone.ok).toBe(true);
});
