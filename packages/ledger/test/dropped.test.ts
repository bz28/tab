import { describe, expect, test } from "vitest";
import {
  carryOver,
  check,
  droppedSettlements,
  indexLedger,
  leftOnPayment,
  linkToShares,
  ME,
  onMe,
  openOn,
  owedToYou,
  paidInCash,
  personCard,
  scanLedger,
  settledBy,
  settledOn,
  splitEven,
  trimSettlements,
  type Ledger,
} from "../src";
import { ledgerOf, must, row } from "./helpers";

/** A $60.00 dinner (pending) split with Sam, and Sam's $30.00 Zelle linked to his share. */
function dinnerPaidBack(): Ledger {
  const rows = [row({ id: "dinner", amount: -6000, pending: true }), row({ id: "zelle", amount: 3000, accountId: "checking" }), row({ id: "posted", amount: -6000 })];
  const split = must(splitEven(ledgerOf(rows), "dinner", [ME, "sam"])).ledger;
  return must(linkToShares(split, "zelle", [{ share: { rowId: "dinner", person: "sam" } }])).ledger;
}
const drop = (l: Ledger, id: string): Ledger => ({ ...l, rows: l.rows.map((r) => (r.id === id ? { ...r, removed: true } : r)) });
const SAM_DINNER = { rowId: "dinner", person: "sam" } as const;

describe("E14 the bank drops a row a payback goes through: the payback counts nowhere, and it's flagged", () => {
  test("E14 the charge is dropped (it never posts): Sam owes $0.00, not 'You owe Sam $30.00', and the Zelle is $30.00 left", () => {
    const l = drop(dinnerPaidBack(), "dinner");
    expect(personCard(l, "sam")).toEqual({ person: "sam", paidFor: 0, paidBack: 0, onMe: 0, owesYou: 0 });
    expect(owedToYou(l).total).toBe(0);
    expect(leftOnPayment(l, "zelle")).toBe(3000);
    expect(leftOnPayment(l, "zelle", indexLedger(l))).toBe(3000);
    expect(settledOn(l, SAM_DINNER)).toBe(0);
    expect(droppedSettlements(l)).toEqual([{ kind: "link", paymentRowId: "zelle", share: SAM_DINNER, amount: 3000 }]);
    // check() still names it (the sync left it; a change never adds one), and the write path lets it be.
    expect(check(l)).toEqual([{ code: "settlement-on-dropped-row", settlement: { kind: "link", paymentRowId: "zelle", share: SAM_DINNER, amount: 3000 } }]);
  });

  test("E14 the payment is dropped (a Zelle reversed): Sam owes $30.00 again, open to link other money to", () => {
    const l = drop(dinnerPaidBack(), "zelle");
    expect(personCard(l, "sam").owesYou).toBe(3000);
    expect(openOn(l, SAM_DINNER)).toBe(3000);
    expect(openOn(l, SAM_DINNER, indexLedger(l))).toBe(3000);
    expect(settledBy(l, SAM_DINNER)).toEqual({ paidBack: 0, onMe: 0 });
    expect(droppedSettlements(l).map((s) => s.kind)).toEqual(["link"]);
    expect(check(l)).toEqual([{ code: "link-from-gone-payment", paymentRowId: "zelle" }]);
    // Other money can pay it back now.
    const other = { ...l, rows: [...l.rows, row({ id: "venmo", amount: 3000 })] };
    expect(linkToShares(other, "venmo", [{ share: SAM_DINNER }]).ok).toBe(true);
  });

  test("E14 cash on a dropped charge is flagged too; on me isn't (it moved your own spend on a row that counts nowhere)", () => {
    const split = must(splitEven(ledgerOf([row({ id: "dinner", amount: -6000 }), row({ id: "tacos", amount: -4000 })]), "dinner", [ME, "sam"])).ledger;
    const both = must(splitEven(split, "tacos", [ME, "sam"])).ledger;
    const marked = must(onMe(must(paidInCash(both, SAM_DINNER)), { rowId: "tacos", person: "sam" }));
    const l = drop(drop(marked, "dinner"), "tacos");
    expect(personCard(l, "sam")).toEqual({ person: "sam", paidFor: 0, paidBack: 0, onMe: 0, owesYou: 0 });
    expect(droppedSettlements(l).map((s) => s.kind)).toEqual(["cash"]);
  });

  test("E14 the index and the scan agree on what counts", () => {
    for (const id of ["dinner", "zelle"]) {
      const l = drop(dinnerPaidBack(), id);
      const at = indexLedger(l);
      const scan = scanLedger(l);
      expect([at.settledOn(SAM_DINNER), at.linkedFrom("zelle")]).toEqual([scan.settledOn(SAM_DINNER), scan.linkedFrom("zelle")]);
    }
  });

  test("E14 a dropped pending charge that posts under a new id: carryOver moves the link there and it counts again", () => {
    const l = drop(dinnerPaidBack(), "dinner");
    const { ledger, loose } = must(carryOver(l, "dinner", "posted"));
    expect(loose).toEqual([]);
    expect(personCard(ledger, "sam").owesYou).toBe(0);
    expect(leftOnPayment(ledger, "zelle")).toBe(0);
    expect(droppedSettlements(ledger)).toEqual([]);
    expect(check(ledger)).toEqual([]);
  });

  test("E15 it posts after you linked that money to something else: your newer link stands, and the old one comes loose", () => {
    const l = drop(dinnerPaidBack(), "dinner");
    const tacos = must(splitEven({ ...l, rows: [...l.rows, row({ id: "tacos", amount: -6000 })] }, "tacos", [ME, "sam"])).ledger;
    const relinked = must(linkToShares(tacos, "zelle", [{ share: { rowId: "tacos", person: "sam" } }])).ledger;
    const { ledger, loose } = must(carryOver(relinked, "dinner", "posted"));
    expect(loose).toEqual([{ kind: "link", paymentRowId: "zelle", share: { rowId: "posted", person: "sam" }, amount: 3000 }]);
    expect(leftOnPayment(ledger, "zelle")).toBe(0);
    expect(openOn(ledger, { rowId: "tacos", person: "sam" })).toBe(0);
    expect(openOn(ledger, { rowId: "posted", person: "sam" })).toBe(3000);
    expect(check(ledger)).toEqual([]);
  });

  test("E15 a trim after a share shrinks lets go only of what counts: a payback from a dropped payment holds nothing", () => {
    const l = drop(dinnerPaidBack(), "zelle");
    const other = must(linkToShares({ ...l, rows: [...l.rows, row({ id: "venmo", amount: 3000 })] }, "venmo", [{ share: SAM_DINNER }])).ledger;
    const { loose } = trimSettlements(other, ["dinner"]);
    expect(loose).toEqual([]);
  });
});

describe("G21 a settlement needs its share: check() says so, so the write path refuses leaving one on nothing", () => {
  test("G21 a link on a share the split no longer has", () => {
    const l = dinnerPaidBack();
    const justMe = must(splitEven(l, "dinner", [ME])).ledger;
    // splitEven lets a settlement on a share it takes away go; put the link back, as an Undo writing slots would.
    const stale = { ...justMe, settlements: l.settlements };
    expect(check(stale)).toContainEqual({ code: "settlement-on-gone-share", settlement: { kind: "link", paymentRowId: "zelle", share: SAM_DINNER, amount: 3000 } });
  });

  test("G21 a link on a starting balance that's gone", () => {
    const l: Ledger = { ...ledgerOf([row({ id: "zelle", amount: 4000 })]), settlements: [{ kind: "link", paymentRowId: "zelle", share: { startingBalanceId: "b1" }, amount: 4000 }] };
    expect(check(l)).toContainEqual({ code: "settlement-on-gone-share", settlement: l.settlements[0] });
    expect(check({ ...l, startingBalances: [{ id: "b1", person: "alex", amount: 4000, date: "2026-11-01" }] })).toEqual([]);
  });
});
