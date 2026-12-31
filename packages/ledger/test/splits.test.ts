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
  restOnMe,
  spreadEvenly,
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
    expect(result).toEqual({ ok: false, error: { code: "custom-gap", gap: -1000, short: true } });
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
    // Sam's $40 spreads evenly over everyone left (Ben's rule): $20 each.
    expect(sharesOf(l, "t")).toEqual([
      { person: ME, amount: -12000 },
      { person: "alex", amount: -8000 },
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

  test("adding to a custom split gives them $0 to fill in; removing spreads evenly even with a $0 share", () => {
    const l0 = must(splitCustom(ledgerOf([row({ id: "t", amount: -1000 })]), "t", [{ person: ME, amount: -1000 }])).ledger;
    const l1 = must(addPerson(l0, "t", "alex")).ledger;
    expect(sharesOf(l1, "t")).toEqual([{ person: ME, amount: -1000 }, { person: "alex", amount: 0 }]);
    const l2 = must(removePerson(l1, "t", ME)).ledger;
    expect(sharesOf(l2, "t")).toEqual([{ person: "alex", amount: -1000 }]);
  });
});

describe("P. Editing a split", () => {
  test("P1 custom split, remove Sam: his share spreads evenly over everyone left, the odd cent on you, to the cent", () => {
    // $80.00: you $45.00, Alex $20.00, Jordan $0.00, Sam $15.01. Sam's $15.01 over three: $5.01 on you, $5.00 each other.
    const l0 = must(
      splitCustom(ledgerOf([row({ id: "t", amount: -8001 })]), "t", [
        { person: "alex", amount: -2000 },
        { person: ME, amount: -4500 },
        { person: "jordan", amount: 0 },
        { person: "sam", amount: -1501 },
      ]),
    ).ledger;
    const l = must(removePerson(l0, "t", "sam")).ledger;
    expect(sharesOf(l, "t")).toEqual([
      { person: "alex", amount: -2500 },
      { person: ME, amount: -5001 },
      { person: "jordan", amount: -500 },
    ]);
    expect(check(l)).toEqual([]);
    // Not you in it: the first people listed take the odd cents.
    expect(spreadEvenly([{ person: "alex", amount: 100 }, { person: "sam", amount: 100 }], 3)).toEqual([
      { person: "alex", amount: 102 },
      { person: "sam", amount: 101 },
    ]);
  });

  test("P1 spreading is exact for any amounts: the result always adds up to what was there", () => {
    for (const removed of [-1, -2, -7, -1001, -99999, 0]) {
      for (let n = 1; n <= 5; n++) {
        const shares = Array.from({ length: n }, (_, i) => ({ person: i === 2 ? ME : `p${i}`, amount: -(i * 137) }));
        const spread = spreadEvenly(shares, removed);
        expect(spread.reduce((a, s) => a + s.amount, 0)).toBe(shares.reduce((a, s) => a + s.amount, 0) + removed);
        const extras = spread.map((s, i) => s.amount - (shares[i]?.amount ?? 0));
        expect(Math.max(...extras) - Math.min(...extras)).toBeLessThanOrEqual(1);
        if (n >= 3 && removed % n !== 0) expect(extras[2]).toBe(Math.min(...extras)); // you take an odd cent first (most negative)
      }
    }
  });

  test("P2 you take the rest: everyone else as typed, yours whatever is left, so it adds up to the row", () => {
    expect(restOnMe(-8000, [{ person: "alex", amount: -2000 }, { person: "sam", amount: -1500 }])).toEqual([
      { person: ME, amount: -4500 },
      { person: "alex", amount: -2000 },
      { person: "sam", amount: -1500 },
    ]);
    // A $ME line passed in is ignored: yours is always the rest.
    expect(restOnMe(-8000, [{ person: ME, amount: -1 }, { person: "alex", amount: -8000 }])[0]).toEqual({ person: ME, amount: 0 });
    // More than the row: yours comes out the other way, and the split can't be saved.
    const over = restOnMe(-8000, [{ person: "alex", amount: -9000 }]);
    expect(over[0]).toEqual({ person: ME, amount: 1000 });
    expect(splitCustom(ledgerOf([row({ id: "t", amount: -8000 })]), "t", over)).toMatchObject({ ok: false });
  });
});
