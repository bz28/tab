import { describe, expect, test } from "vitest";
import {
  applyRefund,
  asIsType,
  changedByYou,
  effectiveLabels,
  carryOver,
  check,
  leftOnPayment,
  linkToShares,
  ME,
  notPayback,
  openOn,
  onMe,
  owedOn,
  refundedOn,
  settledBy,
  paidInCash,
  personCard,
  removePerson,
  splitCustom,
  splitEven,
  totals,
  UTC,
  type Ledger,
} from "../src";
import { labelsOf, ledgerOf, must, row } from "./helpers";


describe("Refunds", () => {
  const dinner = () =>
    must(splitEven(ledgerOf([row({ id: "dinner", amount: -10000 }), row({ id: "refund", amount: 4000 })]), "dinner", [ME, "sam"])).ledger;

  test("G2 +$40 refund on a $100 charge split 50/50: each share drops to $30", () => {
    const l = must(applyRefund(dinner(), "refund", "dinner")).ledger;
    expect(labelsOf(l, "refund")).toMatchObject({ type: "Refund", refundOf: "dinner", categoryId: "restaurants" });
    expect(owedOn(l, { rowId: "dinner", person: "sam" })).toBe(3000);
    expect(totals(l, { tz: UTC })).toMatchObject({ yourSpend: 3000, paidForOthers: 3000, totalPaid: 6000 });
    expect(check(l)).toEqual([]);
  });

  test("a refund bigger than what's left of the charge can't save", () => {
    expect(applyRefund({ ...dinner(), rows: [...dinner().rows, row({ id: "big", amount: 10001 })] }, "big", "dinner")).toMatchObject({
      ok: false,
      error: { code: "refund-too-big", over: 1 },
    });
  });

  test("a refund after Sam paid in full loosens his link rather than leaving him overpaid", () => {
    const l0 = { ...dinner(), rows: [...dinner().rows, row({ id: "v", amount: 5000 })] };
    const l1 = must(linkToShares(l0, "v", [{ share: { rowId: "dinner", person: "sam" } }])).ledger;
    const { ledger, loose } = must(applyRefund(l1, "refund", "dinner"));
    expect(loose).toHaveLength(1);
    expect(personCard(ledger, "sam").owesYou).toBe(3000);
    expect(check(ledger)).toEqual([]);
  });

  test("changing the split later re-spreads its refunds", () => {
    const l0 = must(applyRefund(dinner(), "refund", "dinner")).ledger;
    const l = must(removePerson(l0, "dinner", "sam")).ledger;
    expect(labelsOf(l, "refund").shares).toEqual([{ person: ME, amount: 4000 }]);
    expect(totals(l, { tz: UTC })).toMatchObject({ yourSpend: 6000, paidForOthers: 0 });
    expect(check(l)).toEqual([]);
  });
});

describe("Tips (pending → posted with a higher amount)", () => {
  const lilia = (rows = [row({ id: "pending", amount: -4000, pending: true }), row({ id: "posted", amount: -4800 })]) => ledgerOf(rows);

  test("E2 (math) even split re-splits: $40 split 2 posts as $48, $24 each", () => {
    const l0 = must(splitEven(lilia(), "pending", [ME, "alex"])).ledger;
    const { ledger } = must(carryOver(l0, "pending", "posted"));
    expect(labelsOf(ledger, "posted")).toMatchObject({ mode: "even", shares: [{ person: ME, amount: -2400 }, { person: "alex", amount: -2400 }] });
    expect(ledger.labels.pending).toBeUndefined();
    expect(labelsOf(ledger, "posted").toConfirm).toBeUndefined();
  });

  test("E5 (math) custom split: the tip is spread in proportion and flagged to confirm", () => {
    const l0 = must(splitCustom(lilia(), "pending", [{ person: ME, amount: -3000 }, { person: "alex", amount: -1000 }])).ledger;
    const { ledger } = must(carryOver(l0, "pending", "posted"));
    expect(labelsOf(ledger, "posted")).toMatchObject({
      mode: "custom",
      toConfirm: true,
      shares: [{ person: ME, amount: -3600 }, { person: "alex", amount: -1200 }],
    });
    // Confirming by setting the split again clears the flag.
    const confirmed = must(splitCustom(ledger, "posted", labelsOf(ledger, "posted").shares)).ledger;
    expect(labelsOf(confirmed, "posted").toConfirm).toBeUndefined();
  });

  test("C7 a link made while pending survives the charge posting", () => {
    const rows = [row({ id: "pending", amount: -4000, pending: true }), row({ id: "posted", amount: -4800 }), row({ id: "v", amount: 2000 })];
    const l0 = must(splitEven(lilia(rows), "pending", [ME, "alex"])).ledger;
    const l1 = must(linkToShares(l0, "v", [{ share: { rowId: "pending", person: "alex" } }])).ledger;
    const { ledger, loose } = must(carryOver(l1, "pending", "posted"));
    expect(loose).toEqual([]);
    expect(ledger.settlements).toEqual([{ kind: "link", paymentRowId: "v", share: { rowId: "posted", person: "alex" }, amount: 2000 }]);
    expect(openOn(ledger, { rowId: "posted", person: "alex" })).toBe(400);
  });

  test("a lower posted amount loosens links that no longer fit", () => {
    const rows = [row({ id: "pending", amount: -4000, pending: true }), row({ id: "posted", amount: -3000 }), row({ id: "v", amount: 2000 })];
    const l0 = must(splitEven(lilia(rows), "pending", [ME, "alex"])).ledger;
    const l1 = must(linkToShares(l0, "v", [{ share: { rowId: "pending", person: "alex" } }])).ledger;
    const { ledger, loose } = must(carryOver(l1, "pending", "posted"));
    expect(loose).toHaveLength(1);
    expect(check({ ...ledger, rows: ledger.rows.map((r) => (r.id === "pending" ? { ...r, removed: true } : r)) })).toEqual([]);
  });
});

describe("Money in is one thing at a time", () => {
  test("marking a linked payment as a refund loosens its links, so the money isn't counted twice", () => {
    const l0 = must(
      splitEven(ledgerOf([row({ id: "dinner", amount: -10000 }), row({ id: "back", amount: 4000 })]), "dinner", [ME, "sam"]),
    ).ledger;
    const linked = must(linkToShares(l0, "back", [{ share: { rowId: "dinner", person: "sam" } }])).ledger;
    const { ledger, loose } = must(applyRefund(linked, "back", "dinner"));
    expect(loose).toEqual([{ kind: "link", paymentRowId: "back", share: { rowId: "dinner", person: "sam" }, amount: 4000 }]);
    expect(personCard(ledger, "sam").owesYou).toBe(3000);
  });

  test("linking from a refund makes it a payback and its charge whole again", () => {
    const l0 = must(
      splitEven(ledgerOf([row({ id: "dinner", amount: -10000 }), row({ id: "back", amount: 4000 })]), "dinner", [ME, "sam"]),
    ).ledger;
    const refunded = must(applyRefund(l0, "back", "dinner")).ledger;
    const l = must(linkToShares(refunded, "back", [{ share: { rowId: "dinner", person: "sam" } }])).ledger;
    expect(labelsOf(l, "back")).toMatchObject({ type: "Payback" });
    expect(labelsOf(l, "back").refundOf).toBeUndefined();
    expect(owedOn(l, { rowId: "dinner", person: "sam" })).toBe(5000);
    expect(check(l)).toEqual([]);
  });
});

describe("Carrying a pending row over (round 1 fixes)", () => {
  const dinnerWithPendingPay = (postedAmount: number) =>
    must(
      splitEven(
        ledgerOf([
          row({ id: "dinner", amount: -10000 }),
          row({ id: "pp", amount: 5000, pending: true }),
          row({ id: "posted", amount: postedAmount }),
        ]),
        "dinner",
        [ME, "alex", "sam"],
      ),
    ).ledger;
  const markRemoved = (l: Ledger, id: string): Ledger => ({ ...l, rows: l.rows.map((r) => (r.id === id ? { ...r, removed: true } : r)) });

  test("a linked pending payment's links move with it, so the money can't settle shares twice", () => {
    const l0 = must(linkToShares(dinnerWithPendingPay(5000), "pp", [{ share: { rowId: "dinner", person: "alex" } }])).ledger;
    const { ledger, loose } = must(carryOver(l0, "pp", "posted"));
    const l = markRemoved(ledger, "pp");
    expect(loose).toEqual([]);
    expect(l.settlements).toEqual([{ kind: "link", paymentRowId: "posted", share: { rowId: "dinner", person: "alex" }, amount: 3333 }]);
    expect(leftOnPayment(l, "posted")).toBe(1667);
    expect(check(l)).toEqual([]);
    // Only $16.67 is left to link to Sam, not another $50.
    expect(linkToShares(l, "posted", [{ share: { rowId: "dinner", person: "sam" }, amount: 3333 }])).toMatchObject({
      ok: false,
      error: { code: "payment-over", over: 1666 },
    });
  });

  test("a pending payment that posts for less lets go of the links that no longer fit", () => {
    const l0 = must(
      linkToShares(dinnerWithPendingPay(3000), "pp", [{ share: { rowId: "dinner", person: "alex" } }, { share: { rowId: "dinner", person: "sam" }, amount: 1666 }]),
    ).ledger;
    const { ledger, loose } = must(carryOver(l0, "pp", "posted"));
    expect(loose.map((s) => s.share)).toEqual([{ rowId: "dinner", person: "alex" }, { rowId: "dinner", person: "sam" }]);
    expect(check(markRemoved(ledger, "pp"))).toEqual([]);
  });

  test("a link from a removed payment counts nowhere (the share it paid is open again), and check() reports it", () => {
    const l0 = must(linkToShares(dinnerWithPendingPay(5000), "pp", [{ share: { rowId: "dinner", person: "alex" } }])).ledger;
    const gone = markRemoved(l0, "pp");
    expect(openOn(gone, { rowId: "dinner", person: "alex" })).toBe(3333);
    expect(check(gone)).toEqual([{ code: "link-from-gone-payment", paymentRowId: "pp" }]);
  });

  test("carryOver twice changes nothing", () => {
    const rows = [row({ id: "p", amount: -4000, pending: true }), row({ id: "q", amount: -4800 }), row({ id: "v", amount: 2000 })];
    const l0 = must(linkToShares(must(splitEven(ledgerOf(rows), "p", [ME, "alex"])).ledger, "v", [{ share: { rowId: "p", person: "alex" } }])).ledger;
    const once = must(carryOver(l0, "p", "q")).ledger;
    const twice = must(carryOver(markRemoved(once, "p"), "p", "q"));
    expect(twice.loose).toEqual([]);
    expect(twice.ledger.labels).toEqual(once.labels);
    expect(twice.ledger.settlements).toEqual(once.settlements);
  });

  test("a pending refund that posts is re-derived from its charge, and can't exceed it", () => {
    const rows = [row({ id: "dinner", amount: -10000 }), row({ id: "rp", amount: 4000, pending: true }), row({ id: "rq", amount: 5000 }), row({ id: "big", amount: 15000 })];
    const l0 = must(splitCustom(ledgerOf(rows), "dinner", [{ person: ME, amount: -9000 }, { person: "alex", amount: -1000 }])).ledger;
    const l1 = must(applyRefund(l0, "rp", "dinner")).ledger;
    const { ledger } = must(carryOver(l1, "rp", "rq"));
    expect(labelsOf(ledger, "rq")).toMatchObject({ type: "Refund", refundOf: "dinner", shares: [{ person: ME, amount: 4500 }, { person: "alex", amount: 500 }] });
    expect(labelsOf(ledger, "rq").toConfirm).toBeUndefined();
    expect(carryOver(l1, "rp", "big")).toMatchObject({ ok: false, error: { code: "refund-too-big", over: 5000 } });
  });
});

describe("Carrying a pending row over (round 2 fixes)", () => {
  const markRemoved = (l: Ledger, id: string): Ledger => ({ ...l, rows: l.rows.map((r) => (r.id === id ? { ...r, removed: true } : r)) });

  test("a refund of an untouched pending charge moves to the posted row", () => {
    const rows = [row({ id: "p", amount: -4000, pending: true }), row({ id: "posted", amount: -4000 }), row({ id: "r", amount: 4000 }), row({ id: "r2", amount: 4000 })];
    const l0 = must(applyRefund(ledgerOf(rows), "r", "p")).ledger;
    expect(l0.labels.p).toBeUndefined();
    const l = markRemoved(must(carryOver(l0, "p", "posted")).ledger, "p");
    expect(labelsOf(l, "r").refundOf).toBe("posted");
    expect(applyRefund(l, "r2", "posted")).toMatchObject({ ok: false, error: { code: "refund-too-big", over: 4000 } });
    expect(check(l)).toEqual([]);
    // Left pointing at the removed row, check() would say so.
    expect(check(markRemoved(l0, "p"))).toEqual([{ code: "refund-of-gone-charge", rowId: "r" }]);
  });

  test("a pending charge that posts for less than its refunds lets the extra refunds go", () => {
    const rows = [row({ id: "p", amount: -10000, pending: true }), row({ id: "posted", amount: -5000 }), row({ id: "r1", amount: 3000 }), row({ id: "r2", amount: 3000 })];
    let l0 = must(splitEven(ledgerOf(rows), "p", [ME, "alex"])).ledger;
    l0 = must(applyRefund(l0, "r1", "p")).ledger;
    l0 = must(applyRefund(l0, "r2", "p")).ledger;
    const { ledger, looseRefunds } = must(carryOver(l0, "p", "posted"));
    const l = markRemoved(ledger, "p");
    expect(looseRefunds).toEqual(["r2"]);
    expect(l.labels.r2).toBeUndefined();
    expect(owedOn(l, { rowId: "posted", person: "alex" })).toBe(1000);
    expect(check(l)).toEqual([]);
    // The same refunds on a $50 charge, unfixed, are what check() reports.
    const bad = { ...l0, labels: { ...l0.labels, r1: { ...labelsOf(l0, "r1"), refundOf: "posted" }, r2: { ...labelsOf(l0, "r2"), refundOf: "posted" }, posted: labelsOf(l0, "p") } };
    expect(check(bad)).toContainEqual({ code: "refund-over", rowId: "posted", over: 1000 });
  });
});

describe("Carrying a pending row over: the posted row takes the pending row's place (rounds 3 and 4)", () => {
  const markRemoved = (l: Ledger, id: string): Ledger => ({ ...l, rows: l.rows.map((r) => (r.id === id ? { ...r, removed: true } : r)) });

  test("a posted row that already has decisions of its own is never overwritten: you choose", () => {
    const rows = [row({ id: "p", amount: -4000, pending: true }), row({ id: "posted", amount: -4000 }), row({ id: "r", amount: 1000 })];
    let l0 = must(applyRefund(ledgerOf(rows), "r", "p")).ledger;
    l0 = must(splitEven(l0, "posted", [ME, "alex"])).ledger;
    expect(carryOver(l0, "p", "posted")).toEqual({ ok: false, error: { code: "posted-already-labeled", rowId: "posted" } });
  });

  test("links from an untouched pending payment never land on a posted row that is Income", () => {
    const rows = [row({ id: "d", amount: -2000 }), row({ id: "p", amount: 1000, pending: true }), row({ id: "posted", amount: 1000 })];
    let l0 = must(splitEven(ledgerOf(rows), "d", [ME, "alex"])).ledger;
    l0 = must(linkToShares(l0, "p", [{ share: { rowId: "d", person: "alex" } }])).ledger;
    expect(l0.labels.p).toBeUndefined();
    const income = must(notPayback(l0, "posted")).ledger;
    expect(carryOver(income, "p", "posted")).toMatchObject({ ok: false, error: { code: "posted-already-labeled" } });
    // With the posted row untouched, the links move and it's a Payback like the pending one was.
    const l = markRemoved(must(carryOver(l0, "p", "posted")).ledger, "p");
    expect(l.settlements).toEqual([{ kind: "link", paymentRowId: "posted", share: { rowId: "d", person: "alex" }, amount: 1000 }]);
    expect(labelsOf(l, "posted").type).toBe("Payback");
    expect(totals(l, { tz: UTC }).income).toBe(0);
    expect(check(l)).toEqual([]);
  });

  test("refunds of an untouched pending charge never land on a posted row that isn't a charge", () => {
    const rows = [row({ id: "p", amount: -4000, pending: true }), row({ id: "posted", amount: -4000 }), row({ id: "r", amount: 1000 })];
    const l0 = must(applyRefund(ledgerOf(rows), "r", "p")).ledger;
    const transfer = { ...l0, labels: { ...l0.labels, posted: { type: "Transfer" as const, categoryId: null, mode: "even" as const, shares: [{ person: ME, amount: -4000 }] } } };
    expect(carryOver(transfer, "p", "posted")).toMatchObject({ ok: false, error: { code: "posted-already-labeled" } });
  });

  test("a posted row that went the other way isn't the same purchase", () => {
    const l0 = must(splitEven(ledgerOf([row({ id: "p", amount: -4000, pending: true }), row({ id: "posted", amount: 4000 })]), "p", [ME, "alex"])).ledger;
    expect(carryOver(l0, "p", "posted")).toEqual({ ok: false, error: { code: "sign-changed", rowId: "posted" } });
  });

  test("check() reports a link from money in that isn't a Payback", () => {
    const rows = [row({ id: "d", amount: -2000 }), row({ id: "v", amount: 1000 })];
    let l0 = must(splitEven(ledgerOf(rows), "d", [ME, "alex"])).ledger;
    l0 = must(linkToShares(l0, "v", [{ share: { rowId: "d", person: "alex" } }])).ledger;
    const bad = { ...l0, labels: { ...l0.labels, v: { ...labelsOf(l0, "v"), type: "Income" as const } } };
    expect(check(bad)).toEqual([{ code: "link-from-non-payback", paymentRowId: "v" }]);
  });
});

describe("P. What a share shows", () => {
  test("P5 a refunded charge: each share less its part of the refund is what they owe (Sam's share $50.00 − $20.00 refund = owes $30.00)", () => {
    const l0 = must(splitEven(ledgerOf([row({ id: "dinner", amount: -10000 }), row({ id: "refund", amount: 4000 })]), "dinner", [ME, "sam"])).ledger;
    const l = must(applyRefund(l0, "refund", "dinner")).ledger;
    expect(refundedOn(l, { rowId: "dinner", person: "sam" })).toBe(2000);
    expect(refundedOn(l, { rowId: "dinner", person: ME })).toBe(2000);
    expect(owedOn(l, { rowId: "dinner", person: "sam" })).toBe(5000 - 2000);
    expect(refundedOn(l0, { rowId: "dinner", person: "sam" })).toBe(0);
  });

  test("P11 how a share was settled, by kind: on me is never paid back", () => {
    const l0 = must(splitEven(ledgerOf([row({ id: "tacos", amount: -8000 })]), "tacos", [ME, "alex", "sam"])).ledger;
    const alex = { rowId: "tacos", person: "alex" };
    const sam = { rowId: "tacos", person: "sam" };
    const l = must(paidInCash(must(onMe(l0, alex)), sam, 1000));
    expect(settledBy(l, alex)).toEqual({ paidBack: 0, onMe: 2667 });
    expect(settledBy(l, sam)).toEqual({ paidBack: 1000, onMe: 0 });
    expect(openOn(l, alex)).toBe(0);
  });
});

describe("P46 changedByYou", () => {
  test("P46 a row is changed by you exactly when it has labels of its own; as is otherwise", () => {
    const ledger = ledgerOf([row({ id: "asis", amount: -1000 }), row({ id: "split", amount: -2000 })]);
    const split = must(splitEven(ledger, "split", [ME, "sam"])).ledger;
    expect(changedByYou(split, { id: "asis" })).toBe(false);
    expect(changedByYou(split, { id: "split" })).toBe(true);
    // Its labels then are what it counts by; as is, the bank's.
    const asIs = split.rows[0];
    if (!asIs) throw new Error("no row");
    expect(effectiveLabels(split, asIs).type).toBe(asIsType(asIs));
  });
});
