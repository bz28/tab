import { describe, expect, test } from "vitest";
import {
  addPerson,
  check,
  evenParts,
  evenShares,
  justMe,
  linkToShares,
  leftOnPayment,
  ME,
  notMine,
  personCard,
  proportionalParts,
  removePerson,
  splitCustom,
  splitEven,
  totals,
  UTC,
  type Ledger,
} from "../src";
import { labelsOf, ledgerOf, must, row } from "./helpers";

const sharesOf = (ledger: Ledger, rowId: string) => labelsOf(ledger, rowId).shares;

describe("A. Money math", () => {
  test("A1 split $100 evenly among 3", () => {
    expect(must(evenShares(10000, [ME, "alex", "sam"])).map((s) => s.amount)).toEqual([3334, 3333, 3333]);
    const l = must(splitEven(ledgerOf([row({ id: "r", amount: -10000 })]), "r", [ME, "alex", "sam"])).ledger;
    expect(sharesOf(l, "r").map((s) => s.amount)).toEqual([-3334, -3333, -3333]);
    expect(check(l)).toEqual([]);
  });

  test("A2 a custom split adding to $190 on a $200 charge can't save; the $10 gap is shown", () => {
    const result = splitCustom(ledgerOf([row({ id: "r", amount: -20000 })]), "r", [
      { person: ME, amount: -10000 },
      { person: "alex", amount: -9000 },
    ]);
    expect(result).toEqual({ ok: false, error: { code: "custom-gap", gap: -1000 } });
  });

  test("A3 a row you never touched is 100% yours, in the bank's category", () => {
    const l = ledgerOf([row({ id: "wf", amount: -8640, bankCategoryId: "groceries" })]);
    expect(labelsOf(l, "wf")).toMatchObject({ type: "Spending", categoryId: "groceries", shares: [{ person: ME, amount: -8640 }] });
    expect(totals(l, { tz: UTC })).toMatchObject({ yourSpend: 8640, totalPaid: 8640, paidForOthers: 0, yourSpendByCategory: { groceries: 8640 } });
  });

  test("A4 not mine: $50 for Alex", () => {
    const l = must(notMine(ledgerOf([row({ id: "gift", amount: -5000 })]), "gift", ["alex"])).ledger;
    expect(sharesOf(l, "gift").find((s) => s.person === ME)).toBeUndefined();
    expect(totals(l, { tz: UTC })).toMatchObject({ yourSpend: 0, paidForOthers: 5000, totalPaid: 5000 });
    expect(personCard(l, "alex").owesYou).toBe(5000);
  });

  test("no-one, a duplicate person, or non-cents can't save", () => {
    const l = ledgerOf([row({ id: "r", amount: -1000 })]);
    expect(splitEven(l, "r", [])).toMatchObject({ ok: false, error: { code: "no-people" } });
    expect(splitEven(l, "r", ["alex", "alex"])).toMatchObject({ ok: false, error: { code: "duplicate-person" } });
    expect(splitCustom(l, "r", [{ person: ME, amount: -999.5 }, { person: "alex", amount: -0.5 }])).toMatchObject({
      ok: false,
      error: { code: "not-cents" },
    });
    expect(notMine(l, "r", [ME, "alex"])).toMatchObject({ ok: false });
    // Adds up, but Alex's share has the wrong sign.
    expect(splitCustom(l, "r", [{ person: ME, amount: -1500 }, { person: "alex", amount: 500 }])).toMatchObject({
      ok: false,
      error: { code: "wrong-sign", person: "alex" },
    });
    // And check() catches a wrong-signed share however it got there.
    const bad = { ...l, labels: { r: { type: "Spending" as const, categoryId: null, mode: "custom" as const, shares: [{ person: ME, amount: -1500 }, { person: "alex", amount: 500 }] } } };
    expect(check(bad)).toEqual([{ code: "wrong-sign", rowId: "r", person: "alex" }]);
  });

  test("proportional parts hand out every cent, ties to the earlier part", () => {
    expect(proportionalParts(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(proportionalParts(-4000, [10000, 6000])).toEqual([-2500, -1500]);
    expect(proportionalParts(5, [0, 0])).toEqual([3, 2]);
    expect(proportionalParts(Number.MAX_SAFE_INTEGER, [Number.MAX_SAFE_INTEGER, 1]).reduce((a, b) => a + b)).toBe(Number.MAX_SAFE_INTEGER);
    expect(evenParts(-1, 3)).toEqual([-1, 0, 0]);
  });
});

describe("B. People in a split", () => {
  const fourWay = () => must(splitEven(ledgerOf([row({ id: "t", amount: -20000 })]), "t", [ME, "alex", "sam", "jordan"])).ledger;

  test("B1 remove Jordan from a 4-way $200", () => {
    const l = must(removePerson(fourWay(), "t", "jordan")).ledger;
    expect(sharesOf(l, "t")).toEqual([
      { person: ME, amount: -6667 },
      { person: "alex", amount: -6667 },
      { person: "sam", amount: -6666 },
    ]);
  });

  test("B2 custom (you $100, Alex $60, Sam $40); remove Sam", () => {
    const l0 = must(
      splitCustom(ledgerOf([row({ id: "t", amount: -20000 })]), "t", [
        { person: ME, amount: -10000 },
        { person: "alex", amount: -6000 },
        { person: "sam", amount: -4000 },
      ]),
    ).ledger;
    const l = must(removePerson(l0, "t", "sam")).ledger;
    expect(sharesOf(l, "t")).toEqual([
      { person: ME, amount: -12500 },
      { person: "alex", amount: -7500 },
    ]);
    expect(labelsOf(l, "t").mode).toBe("custom");
  });

  test("B3 remove Jordan after his payback was linked: it comes loose and is flagged; no total changes on its own", () => {
    const base = fourWay();
    const withPay = { ...base, rows: [...base.rows, row({ id: "pay", amount: 5000 })] };
    const linked = must(linkToShares(withPay, "pay", [{ share: { rowId: "t", person: "jordan" } }])).ledger;
    const before = totals(linked, { tz: UTC });
    const { ledger: after, loose } = must(removePerson(linked, "t", "jordan"));
    expect(loose).toEqual([{ kind: "link", paymentRowId: "pay", share: { rowId: "t", person: "jordan" }, amount: 5000 }]);
    expect(after.settlements).toEqual([]);
    expect(leftOnPayment(after, "pay")).toBe(5000);
    const now = totals(after, { tz: UTC });
    expect(now.totalPaid).toBe(before.totalPaid);
    expect(now.income).toBe(before.income);
    expect(check(after)).toEqual([]);
  });

  test("B4 add a 4th person to an even split", () => {
    const l0 = must(splitEven(ledgerOf([row({ id: "t", amount: -10001 })]), "t", [ME, "alex", "sam"])).ledger;
    const l = must(addPerson(l0, "t", "jordan")).ledger;
    expect(sharesOf(l, "t").map((s) => s.amount)).toEqual([-2501, -2500, -2500, -2500]);
    expect(addPerson(l, "t", "jordan")).toMatchObject({ ok: false, error: { code: "same-person-twice" } });
  });

  test("B5 remove everyone but you: becomes just me", () => {
    const l0 = must(splitEven(ledgerOf([row({ id: "t", amount: -9000 })]), "t", [ME, "alex", "sam"])).ledger;
    const l = must(removePerson(must(removePerson(l0, "t", "alex")).ledger, "t", "sam")).ledger;
    expect(sharesOf(l, "t")).toEqual([{ person: ME, amount: -9000 }]);
    expect(l.labels.t).toEqual(must(justMe(l0, "t")).ledger.labels.t);
    expect(removePerson(l, "t", ME)).toMatchObject({ ok: false, error: { code: "last-person" } });
  });

  test("adding to a custom split gives them $0 to fill in; removing spreads in proportion even with a $0 share", () => {
    const l0 = must(splitCustom(ledgerOf([row({ id: "t", amount: -1000 })]), "t", [{ person: ME, amount: -1000 }])).ledger;
    const l1 = must(addPerson(l0, "t", "alex")).ledger;
    expect(sharesOf(l1, "t")).toEqual([{ person: ME, amount: -1000 }, { person: "alex", amount: 0 }]);
    const l2 = must(removePerson(l1, "t", ME)).ledger;
    expect(sharesOf(l2, "t")).toEqual([{ person: "alex", amount: -1000 }]);
  });
});
