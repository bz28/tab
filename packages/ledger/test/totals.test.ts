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
  splitCustom,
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
