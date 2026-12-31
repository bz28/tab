import { describe, expect, test } from "vitest";
import {
  linkToShares,
  localDate,
  ME,
  NEW_YORK,
  onMe,
  owedToYou,
  paidInCash,
  personCard,
  purchaseDate,
  addsTo,
  COUNTED,
  countedIn,
  rowTotals,
  spendGroupOf,
  UNCATEGORIZED,
  splitCustom,
  spendGroups,
  splitEven,
  totals,
  UTC,
  utcSeconds,
  type Totals,
} from "../src";
import { ledgerOf, must, row } from "./helpers";

describe("H. Totals and dates", () => {
  test("H2 December, after Sam paid in January: owed to you shows today's $0, not December's $70", () => {
    const l0 = must(
      splitCustom(
        ledgerOf([row({ id: "t", amount: -14000, postedDate: "2026-12-03" }), row({ id: "jan", amount: 7000, postedDate: "2027-01-02" })]),
        "t",
        [{ person: ME, amount: -7000 }, { person: "sam", amount: -7000 }],
      ),
    ).ledger;
    const l = must(linkToShares(l0, "jan", [{ share: { rowId: "t", person: "sam" } }])).ledger;
    // Owed to you takes no date range: it is always the balance as of today.
    expect(owedToYou(l).total).toBe(0);
    expect(totals(l, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK }).paidForOthers).toBe(7000);
  });

  test("H3 Alex's card: paid for − paid back = owes you, all time; on me separate and in your spend", () => {
    const l0 = ledgerOf([
      row({ id: "a", amount: -10000, postedDate: "2026-11-02" }),
      row({ id: "b", amount: -6000, postedDate: "2026-12-05" }),
      row({ id: "c", amount: -4000, postedDate: "2026-12-20" }),
      row({ id: "v", amount: 3000 }),
    ]);
    const withStart = { ...l0, startingBalances: [{ id: "old", person: "alex", amount: 4000, date: "2026-10-01" }] };
    let l = must(splitEven(withStart, "a", [ME, "alex"])).ledger;
    l = must(splitEven(l, "b", [ME, "alex"])).ledger;
    l = must(splitEven(l, "c", [ME, "alex"])).ledger;
    l = must(linkToShares(l, "v", [{ share: { startingBalanceId: "old" } }])).ledger;
    l = must(paidInCash(l, { rowId: "a", person: "alex" }, 2000));
    l = must(onMe(l, { rowId: "c", person: "alex" }));
    const card = personCard(l, "alex");
    // Paid for: 50 + 30 + 20 (shares) + 40 (starting balance) − 20 on me = 120.
    expect(card).toEqual({ person: "alex", paidFor: 12000, paidBack: 5000, onMe: 2000, owesYou: 7000 });
    expect(card.paidFor - card.paidBack).toBe(card.owesYou);
    expect(totals(l, { from: "2026-12-01", to: "2026-12-31", tz: UTC }).yourSpend).toBe(3000 + 2000 + 2000);
  });

  test("H4 an 11:30pm Dec 31 charge, posted Jan 2, counts in December (New York time)", () => {
    const nye = row({ id: "nye", amount: -6500, postedDate: "2027-01-02", authorizedAt: "2027-01-01T04:30:00Z" });
    expect(purchaseDate(nye, NEW_YORK)).toBe("2026-12-31");
    expect(purchaseDate(nye, UTC)).toBe("2027-01-01");
    const l = ledgerOf([nye]);
    expect(totals(l, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK }).yourSpend).toBe(6500);
    expect(totals(l, { from: "2027-01-01", to: "2027-01-31", tz: NEW_YORK }).yourSpend).toBe(0);
  });

  test("H5 a custom date range equals its months added up", () => {
    let l = ledgerOf([
      row({ id: "nov", amount: -1234, postedDate: "2026-11-30", bankCategoryId: "groceries" }),
      row({ id: "dec", amount: -20000, postedDate: "2026-12-15", pending: true }),
      row({ id: "nye", amount: -6500, postedDate: "2027-01-02", authorizedAt: "2027-01-01T04:59:59Z" }),
      row({ id: "jan", amount: 500, postedDate: "2027-01-20" }),
    ]);
    l = must(splitEven(l, "dec", [ME, "alex", "sam"])).ledger;
    const month = (from: string, to: string) => totals(l, { from, to, tz: NEW_YORK });
    const add = (a: Totals, b: Totals): Totals => ({
      yourSpend: a.yourSpend + b.yourSpend,
      paidForOthers: a.paidForOthers + b.paidForOthers,
      totalPaid: a.totalPaid + b.totalPaid,
      income: a.income + b.income,
      yourSpendByCategory: Object.fromEntries(
        [...new Set([...Object.keys(a.yourSpendByCategory), ...Object.keys(b.yourSpendByCategory)])].map((k) => [
          k,
          (a.yourSpendByCategory[k] ?? 0) + (b.yourSpendByCategory[k] ?? 0),
        ]),
      ),
      pending: { yourSpend: a.pending.yourSpend + b.pending.yourSpend, totalPaid: a.pending.totalPaid + b.pending.totalPaid },
    });
    const range = month("2026-11-01", "2027-01-31");
    expect(range).toEqual(add(add(month("2026-11-01", "2026-11-30"), month("2026-12-01", "2026-12-31")), month("2027-01-01", "2027-01-31")));
    expect(range.pending).toEqual({ yourSpend: 6667, totalPaid: 20000 });
  });

  test("transfers count nowhere; pending counts and is marked", () => {
    let l = ledgerOf([row({ id: "out", amount: -150000 }), row({ id: "in", amount: 150000 }), row({ id: "p", amount: -4000, pending: true })]);
    l = { ...l, labels: { out: { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -150000 }] }, in: { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: 150000 }] } } };
    expect(totals(l, { tz: UTC })).toMatchObject({ yourSpend: 4000, totalPaid: 4000, income: 0, pending: { yourSpend: 4000, totalPaid: 4000 } });
  });

  test("New York time: daylight saving starts and ends on the right moments", () => {
    // 2026: DST from Sun Mar 8, 2am EST (07:00Z) to Sun Nov 1, 2am EDT (06:00Z).
    expect(NEW_YORK.offsetMinutes(utcSeconds("2026-03-08T06:59:59Z"))).toBe(-300);
    expect(NEW_YORK.offsetMinutes(utcSeconds("2026-03-08T07:00:00Z"))).toBe(-240);
    expect(NEW_YORK.offsetMinutes(utcSeconds("2026-11-01T05:59:59Z"))).toBe(-240);
    expect(NEW_YORK.offsetMinutes(utcSeconds("2026-11-01T06:00:00Z"))).toBe(-300);
    expect(localDate("2026-07-01T03:59:00Z", NEW_YORK)).toBe("2026-06-30");
    expect(localDate("2026-07-01T04:00:00Z", NEW_YORK)).toBe("2026-07-01");
    expect(localDate("2026-12-31T23:30:00-05:00", NEW_YORK)).toBe("2026-12-31");
    expect(localDate("2024-02-29T12:00:00.123+0000", UTC)).toBe("2024-02-29");
    for (const bad of ["Dec 31", "2026-13-01T00:00:00Z", "2026-02-30T00:00:00Z", "2026-12-31T24:00:00Z", "2026-12-31T23:60:00Z", "2026-12-31T23:00:00+25:00"]) {
      expect(() => utcSeconds(bad)).toThrow();
    }
  });
});

describe("Home's numbers (J7)", () => {
  test("J7 totals for a list's rows add up to what the list shows", () => {
    let l = ledgerOf([
      row({ id: "a", amount: -10000, postedDate: "2026-12-02", bankCategoryId: "restaurants" }),
      row({ id: "b", amount: -6000, postedDate: "2026-12-05", bankCategoryId: "groceries" }),
      row({ id: "c", amount: -4000, postedDate: "2026-11-20", bankCategoryId: "restaurants" }),
    ]);
    l = must(splitEven(l, "a", [ME, "alex"])).ledger;
    const december = { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK };
    expect(totals(l, { ...december, rows: new Set(["a"]) })).toMatchObject({ yourSpend: 5000, paidForOthers: 5000, totalPaid: 10000 });
    // The limit narrows the range; it never adds a row from outside it.
    expect(totals(l, { ...december, rows: new Set(["a", "c"]) }).totalPaid).toBe(10000);
    expect(totals(l, { ...december, rows: new Set() }).totalPaid).toBe(0);
  });

  test("J7 the category bar: subcategories roll into their parent, top groups plus Other add up to your spend", () => {
    const byCategory = { tacos: 3000, restaurants: 2000, groceries: 4000, bars: 1000, fees: 175, gifts: 500, travel: -2000, uncategorized: 800 };
    const { groups, other } = spendGroups(byCategory, { tacos: "restaurants" }, 3);
    expect(groups).toEqual([
      { categoryId: "restaurants", yourSpend: 5000 },
      { categoryId: "groceries", yourSpend: 4000 },
      { categoryId: "bars", yourSpend: 1000 },
    ]);
    // fees + gifts + uncategorized − the refunded travel
    expect(other).toBe(175 + 500 + 800 - 2000);
    expect(groups.reduce((a, g) => a + g.yourSpend, other)).toBe(Object.values(byCategory).reduce((a, b) => a + b, 0));
    expect(spendGroups({}, {}, 5)).toEqual({ groups: [], other: 0, rest: [] });
  });
});

describe("P. Home's numbers open exactly their rows", () => {
  test("P30 each row adds what the totals count: a split, on me, a refund, a pending charge and a transfer", () => {
    let l = ledgerOf([
      row({ id: "tickets", amount: -18000, postedDate: "2026-12-04", bankCategoryId: "fun" }),
      row({ id: "tacos", amount: -6000, postedDate: "2026-12-06", bankCategoryId: "restaurants" }),
      row({ id: "refund", amount: 2000, postedDate: "2026-12-08", bankCategoryId: "fun" }),
      row({ id: "bar", amount: -4000, postedDate: "2026-12-10", pending: true }),
      row({ id: "move", amount: -50000, postedDate: "2026-12-12" }),
    ]);
    l = must(splitEven(l, "tickets", [ME, "alex", "sam"])).ledger;
    l = must(splitEven(l, "tacos", ["alex"])).ledger;
    l = must(onMe(l, { rowId: "tacos", person: "alex" }, 1500));
    l = {
      ...l,
      labels: { ...l.labels, refund: { type: "Refund", categoryId: "fun", mode: "even", shares: [{ person: ME, amount: 2000 }] } },
    };
    l = { ...l, labels: { ...l.labels, move: { type: "Transfer", categoryId: null, mode: "even", shares: [{ person: ME, amount: -50000 }] } } };
    const r = (id: string) => rowTotals(l, l.rows.find((x) => x.id === id) ?? expect.fail(`no row ${id}`));
    expect(r("tickets")).toMatchObject({ yourSpend: 6000, paidForOthers: 12000, totalPaid: 18000, categoryId: "fun" });
    // Alex's $60 tacos, $15 of it put on you: $15 your spend, $45 paid for others.
    expect(r("tacos")).toMatchObject({ yourSpend: 1500, paidForOthers: 4500, totalPaid: 6000 });
    expect(r("refund")).toMatchObject({ yourSpend: -2000, totalPaid: -2000 });
    expect(addsTo(r("bar"), "pending")).toBe(4000);
    expect(addsTo(r("tickets"), "pending")).toBe(0);
    expect(COUNTED.map((c) => addsTo(r("move"), c))).toEqual([0, 0, 0, 0]);
    // The period's totals are these rows added up, number by number.
    const t = totals(l, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK });
    const ids = ["tickets", "tacos", "refund", "bar", "move"];
    const of = (c: (typeof COUNTED)[number]) => ids.reduce((s, id) => s + addsTo(r(id), c), 0);
    for (const c of COUNTED) expect(of(c), c).toBe(countedIn(t, c));
    expect([t.yourSpend, t.paidForOthers, t.totalPaid, t.pending.yourSpend]).toEqual([9500, 16500, 26000, 4000]);
  });

  test("P31 a category's group on Home: its parent, itself, or no category", () => {
    expect(spendGroupOf("tacos", { tacos: "restaurants" })).toBe("restaurants");
    expect(spendGroupOf("bars", { tacos: "restaurants" })).toBe("bars");
    expect(spendGroupOf(null, {})).toBe(UNCATEGORIZED);
    // The bar's groups are the same groups: Other is every group not on top.
    const { groups, other, rest } = spendGroups({ tacos: 3000, bars: 1000, uncategorized: 500 }, { tacos: "restaurants" }, 1);
    expect(groups.map((g) => g.categoryId)).toEqual(["restaurants"]);
    expect(other).toBe(1500);
    // Other is exactly the groups not on top, which its line opens.
    expect(rest).toEqual([
      { categoryId: "bars", yourSpend: 1000 },
      { categoryId: UNCATEGORIZED, yourSpend: 500 },
    ]);
  });
});
