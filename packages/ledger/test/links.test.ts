import { describe, expect, test } from "vitest";
import {
  check,
  leftOnPayment,
  linkToPerson,
  linkToShares,
  ME,
  notPayback,
  onMe,
  openOn,
  owedToYou,
  paidInCash,
  personCard,
  setRestIsIncome,
  splitCustom,
  splitEven,
  totals,
  unlink,
  unsettle,
  UTC,
  withMoneyLeft,
  type Ledger,
  type Row,
  type Share,
  type ShareRef,
} from "../src";
import { labelsOf, ledgerOf, must, row } from "./helpers";

const share = (rowId: string, person: string): ShareRef => ({ rowId, person });

/** A ledger with one custom-split charge and the given money in. */
function charged(amount: number, shares: Share[], extra: Row[] = [], rowId = "t"): Ledger {
  return must(splitCustom(ledgerOf([row({ id: rowId, amount }), ...extra]), rowId, shares)).ledger;
}

describe("C. Linking money in", () => {
  test("C1 tickets: you $60, Alex $70, Sam $70; Alex pays Dec 4, Sam pays Jan 2", () => {
    const l0 = charged(
      -20000,
      [
        { person: ME, amount: -6000 },
        { person: "alex", amount: -7000 },
        { person: "sam", amount: -7000 },
      ],
      [row({ id: "alex-pay", amount: 7000, postedDate: "2026-12-04" }), row({ id: "sam-pay", amount: 7000, postedDate: "2027-01-02" })],
    );
    const l1 = must(linkToShares(l0, "alex-pay", [{ share: share("t", "alex") }])).ledger;
    // Before Jan 2, Sam owes.
    expect(owedToYou(l1).byPerson).toMatchObject({ alex: 0, sam: 7000 });
    const l2 = must(linkToShares(l1, "sam-pay", [{ share: share("t", "sam") }])).ledger;
    expect(totals(l2, { from: "2026-12-01", to: "2026-12-31", tz: UTC }).yourSpend).toBe(6000);
    expect(totals(l2, { from: "2027-01-01", to: "2027-01-31", tz: UTC }).yourSpend).toBe(0);
    expect(owedToYou(l2).total).toBe(0);
  });

  const ticketsAlex50Sam60: Share[] = [
    { person: ME, amount: -9000 },
    { person: "alex", amount: -5000 },
    { person: "sam", amount: -6000 },
  ];

  test("C2 +$110 linked as Alex $50 + Sam $60: both settled", () => {
    const l0 = charged(-20000, ticketsAlex50Sam60, [row({ id: "zelle", amount: 11000 })]);
    const l = must(linkToShares(l0, "zelle", [{ share: share("t", "alex"), amount: 5000 }, { share: share("t", "sam"), amount: 6000 }])).ledger;
    expect(openOn(l, share("t", "alex"))).toBe(0);
    expect(openOn(l, share("t", "sam"))).toBe(0);
    expect(leftOnPayment(l, "zelle")).toBe(0);
    expect(labelsOf(l, "zelle").type).toBe("Payback");
  });

  test("C3 one payment covers several purchases: +$150 covers tickets (Alex $50, Sam $60) and dinner (Alex $40)", () => {
    const l0 = charged(-20000, ticketsAlex50Sam60, [row({ id: "dinner", amount: -8000 }), row({ id: "v150", amount: 15000 })]);
    const l1 = must(splitCustom(l0, "dinner", [{ person: ME, amount: -4000 }, { person: "alex", amount: -4000 }])).ledger;
    const l = must(
      linkToShares(l1, "v150", [{ share: share("t", "alex") }, { share: share("t", "sam") }, { share: share("dinner", "alex") }]),
    ).ledger;
    expect([share("t", "alex"), share("t", "sam"), share("dinner", "alex")].map((s) => openOn(l, s))).toEqual([0, 0, 0]);
    expect(leftOnPayment(l, "v150")).toBe(0);
  });

  test("C4 Alex pays $40 of $70: owes $30", () => {
    const l0 = charged(-14000, [{ person: ME, amount: -7000 }, { person: "alex", amount: -7000 }], [row({ id: "v40", amount: 4000 })]);
    const l = must(linkToShares(l0, "v40", [{ share: share("t", "alex") }])).ledger;
    expect(personCard(l, "alex").owesYou).toBe(3000);
  });

  test("C5 +$160 in, only $150 owed: $150 linked, $10 left, ready to link later", () => {
    const l0 = charged(-30000, [{ person: ME, amount: -15000 }, { person: "alex", amount: -15000 }], [row({ id: "v160", amount: 16000 }), row({ id: "lunch", amount: -2000 })]);
    const l1 = must(linkToPerson(l0, "v160", "alex", UTC)).ledger;
    expect(leftOnPayment(l1, "v160")).toBe(1000);
    // The $10 counts as neither spend nor income (the untouched $20 lunch is the other $20 of spend).
    expect(totals(l1, { tz: UTC })).toMatchObject({ income: 0, yourSpend: 17000 });
    // Next week: a new lunch with Alex takes the $10.
    const l2 = must(splitEven(l1, "lunch", [ME, "alex"])).ledger;
    const l3 = must(linkToShares(l2, "v160", [{ share: share("lunch", "alex") }])).ledger;
    expect(leftOnPayment(l3, "v160")).toBe(0);
    expect(personCard(l3, "alex").owesYou).toBe(0);
  });

  test('C6 pick $160 of shares for a +$150 payment: save waits, "$10 over"', () => {
    const l0 = charged(-20000, ticketsAlex50Sam60, [row({ id: "dinner", amount: -16000 }), row({ id: "v150", amount: 15000 })]);
    const l1 = must(splitCustom(l0, "dinner", [{ person: ME, amount: -6000 }, { person: "alex", amount: -10000 }])).ledger;
    const result = linkToShares(l1, "v150", [{ share: share("t", "sam"), amount: 6000 }, { share: share("dinner", "alex"), amount: 10000 }]);
    expect(result).toEqual({ ok: false, error: { code: "payment-over", over: 1000 } });
  });

  test("C7 payback arrives while the charge is still pending: links fine, survives posting (see adjust tests)", () => {
    const l0 = must(
      splitEven(ledgerOf([row({ id: "p", amount: -4000, pending: true }), row({ id: "v", amount: 2000 })]), "p", [ME, "alex"]),
    ).ledger;
    const l = must(linkToShares(l0, "v", [{ share: share("p", "alex") }])).ledger;
    expect(openOn(l, share("p", "alex"))).toBe(0);
  });

  test("C8 Alex's one payment covers his share and Sam's: both settled; no extra credit for Alex", () => {
    const l0 = charged(
      -20000,
      [
        { person: ME, amount: -6667 },
        { person: "alex", amount: -6667 },
        { person: "sam", amount: -6666 },
      ],
      [row({ id: "v", amount: 13333, name: "Alex Chen" })],
    );
    const l = must(linkToShares(l0, "v", [{ share: share("t", "alex") }, { share: share("t", "sam") }])).ledger;
    expect(personCard(l, "alex")).toMatchObject({ paidBack: 6667, owesYou: 0 });
    expect(personCard(l, "sam")).toMatchObject({ paidBack: 6666, owesYou: 0 });
  });

  test("C9 unlink: balances return exactly", () => {
    const l0 = charged(-20000, ticketsAlex50Sam60, [row({ id: "v", amount: 11000 })]);
    const l1 = must(linkToShares(l0, "v", [{ share: share("t", "alex") }, { share: share("t", "sam") }])).ledger;
    const l2 = unlink(unlink(l1, "v", share("t", "alex")), "v", share("t", "sam"));
    expect(l2.settlements).toEqual(l0.settlements);
    expect(owedToYou(l2)).toEqual(owedToYou(l0));
    expect(totals(l2, { tz: UTC })).toEqual(totals(l0, { tz: UTC }));
    // The payment is back to all of it "$X left", to link again (never Income on its own).
    expect(withMoneyLeft(l2)).toEqual([{ rowId: "v", left: 11000 }]);
  });

  test("C10 link +$120 to Alex as a person: oldest open shares first; each piece shown", () => {
    // Listed newest first, to prove the order comes from the purchase dates.
    const l0 = ledgerOf([
      row({ id: "dinner", amount: -8000, postedDate: "2026-12-10" }),
      row({ id: "tickets", amount: -10000, postedDate: "2026-12-03" }),
      row({ id: "z", amount: 12000 }),
    ]);
    const l1 = must(splitCustom(l0, "dinner", [{ person: ME, amount: -4000 }, { person: "alex", amount: -4000 }])).ledger;
    const l2 = must(splitCustom(l1, "tickets", [{ person: ME, amount: -5000 }, { person: "alex", amount: -5000 }])).ledger;
    const { ledger, links } = must(linkToPerson(l2, "z", "alex", UTC));
    expect(links.map((s) => [s.share, s.amount])).toEqual([
      [share("tickets", "alex"), 5000],
      [share("dinner", "alex"), 4000],
    ]);
    expect(leftOnPayment(ledger, "z")).toBe(3000);
    expect(linkToPerson(l2, "z", "alex", UTC, 12001)).toMatchObject({ ok: false, error: { code: "payment-over", over: 1 } });
  });

  test("C11 a Chase Zelle or deposit works the same as a Venmo", () => {
    for (const accountId of ["checking", "venmo"]) {
      const l0 = charged(-10000, [{ person: ME, amount: -5000 }, { person: "alex", amount: -5000 }], [row({ id: "in", amount: 5000, accountId })]);
      const l = must(linkToPerson(l0, "in", "alex", UTC)).ledger;
      expect(personCard(l, "alex").owesYou).toBe(0);
    }
  });

  test('C12 mark Sam\'s share "Paid in cash": settled, no row, recorded as cash', () => {
    const l0 = charged(-10000, [{ person: ME, amount: -5000 }, { person: "sam", amount: -5000 }]);
    const l = must(paidInCash(l0, share("t", "sam")));
    expect(l.settlements).toEqual([{ kind: "cash", share: share("t", "sam"), amount: 5000 }]);
    expect(personCard(l, "sam")).toMatchObject({ paidBack: 5000, owesYou: 0 });
    expect(l.rows).toEqual(l0.rows);
    expect(unsettle(l, "cash", share("t", "sam")).settlements).toEqual([]);
  });

  test('C13 "On me" for Alex\'s $20: Alex settled; your spend +$20 in that category', () => {
    const l0 = charged(-4000, [{ person: ME, amount: -2000 }, { person: "alex", amount: -2000 }]);
    const before = totals(l0, { tz: UTC });
    const l = must(onMe(l0, share("t", "alex")));
    const after = totals(l, { tz: UTC });
    expect(after.yourSpend - before.yourSpend).toBe(2000);
    expect(after.yourSpendByCategory.restaurants).toBe(4000);
    expect(after.paidForOthers).toBe(0);
    expect(after.totalPaid).toBe(before.totalPaid);
    expect(personCard(l, "alex")).toEqual({ person: "alex", paidFor: 0, paidBack: 0, onMe: 2000, owesYou: 0 });
  });

  test('C14 a Venmo you received is "not a payback": Income, never touches balances', () => {
    const l0 = charged(-4000, [{ person: ME, amount: -2000 }, { person: "alex", amount: -2000 }], [row({ id: "gift", amount: 2500 })]);
    const owedBefore = owedToYou(l0);
    // Untouched, it's unsorted: all of it "$X left", not income.
    expect(withMoneyLeft(l0)).toEqual([{ rowId: "gift", left: 2500 }]);
    expect(totals(l0, { tz: UTC }).income).toBe(0);
    const { ledger, loose } = must(notPayback(l0, "gift"));
    expect(loose).toEqual([]);
    expect(labelsOf(ledger, "gift").type).toBe("Income");
    expect(totals(ledger, { tz: UTC }).income).toBe(2500);
    expect(withMoneyLeft(ledger)).toEqual([]);
    expect(owedToYou(ledger)).toEqual(owedBefore);
  });

  test("C15 Alex sends $100 for his and Sam's shares: filled in tick order, every amount editable", () => {
    const shares: Share[] = [
      { person: ME, amount: -6667 },
      { person: "alex", amount: -6667 },
      { person: "sam", amount: -6666 },
    ];
    const l0 = charged(-20000, shares, [row({ id: "v", amount: 10000 })]);
    const { ledger, links } = must(linkToShares(l0, "v", [{ share: share("t", "alex") }, { share: share("t", "sam") }]));
    expect(links.map((s) => s.amount)).toEqual([6667, 3333]);
    expect(personCard(ledger, "sam").owesYou).toBe(3333);
    // Edited by hand instead: $50 each.
    const edited = must(linkToShares(l0, "v", [{ share: share("t", "alex"), amount: 5000 }, { share: share("t", "sam"), amount: 5000 }])).ledger;
    expect(personCard(edited, "alex").owesYou).toBe(1667);
    expect(personCard(edited, "sam").owesYou).toBe(1666);
  });

  test('C16 a payment with $10 left: badge, filter, and setting the rest to income moves only that $10', () => {
    const l0 = charged(-30000, [{ person: ME, amount: -15000 }, { person: "alex", amount: -15000 }], [row({ id: "v160", amount: 16000 })]);
    expect(withMoneyLeft(l0)).toEqual([{ rowId: "v160", left: 16000 }]);
    expect(totals(l0, { tz: UTC }).income).toBe(0);
    const l1 = must(linkToPerson(l0, "v160", "alex", UTC)).ledger;
    expect(withMoneyLeft(l1)).toEqual([{ rowId: "v160", left: 1000 }]);
    const l2 = must(setRestIsIncome(l1, "v160", true));
    expect(withMoneyLeft(l2)).toEqual([]);
    expect(totals(l2, { tz: UTC }).income - totals(l1, { tz: UTC }).income).toBe(1000);
    expect(l2.settlements).toEqual(l1.settlements);
    expect(owedToYou(l2)).toEqual(owedToYou(l1));
  });

  test("links never exceed a share's open amount, and only money in links", () => {
    const l0 = charged(-4000, [{ person: ME, amount: -2000 }, { person: "alex", amount: -2000 }], [row({ id: "v", amount: 5000 })]);
    expect(linkToShares(l0, "v", [{ share: share("t", "alex"), amount: 2001 }])).toMatchObject({ ok: false, error: { code: "share-over", over: 1 } });
    expect(linkToShares(l0, "v", [{ share: share("t", ME) }])).toMatchObject({ ok: false, error: { code: "not-owed" } });
    expect(linkToShares(l0, "t", [{ share: share("t", "alex") }])).toMatchObject({ ok: false, error: { code: "not-money-in" } });
    expect(linkToPerson(l0, "t", "alex", UTC)).toMatchObject({ ok: false, error: { code: "not-money-in" } });
    expect(linkToPerson(l0, "nope", "alex", UTC)).toMatchObject({ ok: false, error: { code: "not-found" } });
    expect(paidInCash(l0, share("t", "alex"), 2001)).toMatchObject({ ok: false, error: { code: "share-over" } });
    // Linking the same share twice from one payment adds up to one link.
    const l1 = must(linkToShares(l0, "v", [{ share: share("t", "alex"), amount: 500 }])).ledger;
    const l2 = must(linkToShares(l1, "v", [{ share: share("t", "alex"), amount: 500 }])).ledger;
    expect(l2.settlements).toEqual([{ kind: "link", paymentRowId: "v", share: share("t", "alex"), amount: 1000 }]);
    expect(check(l2)).toEqual([]);
  });
});
