import { describe, expect, test } from "vitest";
import {
  applyRefund,
  carryOver,
  check,
  linkToShares,
  ME,
  openOn,
  owedOn,
  personCard,
  removePerson,
  splitCustom,
  splitEven,
  totals,
  UTC,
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
