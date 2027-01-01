import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { applyRefund, check, leftOnPayment, ME, onMeFor, openOn, paidAnotherWay, paidBackFor, personCard, splitCustom, totals, UTC, type Ledger } from "../src";
import { labelsOf, ledgerOf, must, row } from "./helpers";

const islandGrind = () => ledgerOf([row({ id: "island", amount: -17365, name: "Island Grind" }), row({ id: "sean-47", amount: 4700, name: "Sean Diaz" })]);
const withSean = (l: Ledger): Ledger => ({ ...l, people: [...l.people, { id: "sean", name: "Sean Diaz" }] });

describe("N. Money in: what did they pay you back for", () => {
  test("N2 Island Grind −$173.65, Sean pays +$47: Sean's share is $47, linked; your spend on it $126.65, Sean settled", () => {
    const out = must(paidBackFor(withSean(islandGrind()), "sean-47", "sean", [{ rowId: "island", amount: 4700 }]));
    // Sean wasn't on it: his share says this payback made it.
    expect(labelsOf(out.ledger, "island").shares).toEqual([
      { person: ME, amount: -12665 },
      { person: "sean", amount: -4700, madeBy: "sean-47" },
    ]);
    expect(out.links).toEqual([{ kind: "link", paymentRowId: "sean-47", share: { rowId: "island", person: "sean" }, amount: 4700 }]);
    expect(totals(out.ledger, { tz: UTC }).yourSpend).toBe(12665);
    expect(personCard(out.ledger, "sean").owesYou).toBe(0);
    expect(leftOnPayment(out.ledger, "sean-47")).toBe(0);
    expect(labelsOf(out.ledger, "sean-47").type).toBe("Payback");
    expect(check(out.ledger)).toEqual([]);
  });

  test("N3 several purchases, and only out of your own part: more than yours, more than the payment, or not a purchase is refused", () => {
    const l = withSean(ledgerOf([row({ id: "a", amount: -3000 }), row({ id: "b", amount: -5000 }), row({ id: "pay", amount: 4700 }), row({ id: "in", amount: 900 })]));
    const two = must(paidBackFor(l, "pay", "sean", [{ rowId: "a", amount: 2000 }, { rowId: "b", amount: 2700 }]));
    expect(openOn(two.ledger, { rowId: "a", person: "sean" })).toBe(0);
    expect(labelsOf(two.ledger, "b").shares).toEqual([{ person: ME, amount: -2300 }, { person: "sean", amount: -2700, madeBy: "pay" }]);
    expect(paidBackFor(l, "pay", "sean", [{ rowId: "a", amount: 3001 }])).toMatchObject({ ok: false, error: { code: "more-than-yours", over: 1 } });
    expect(paidBackFor(l, "pay", "sean", [{ rowId: "a", amount: 3000 }, { rowId: "b", amount: 1701 }])).toMatchObject({ ok: false, error: { code: "payment-over", over: 1 } });
    expect(paidBackFor(l, "pay", "sean", [{ rowId: "in", amount: 100 }])).toMatchObject({ ok: false, error: { code: "not-a-purchase" } });
    expect(paidBackFor(l, "pay", "sean", [{ rowId: "a", amount: 0 }])).toMatchObject({ ok: false, error: { code: "not-cents" } });
    // Less than the payment leaves "$X left" on it.
    expect(leftOnPayment(must(paidBackFor(l, "pay", "sean", [{ rowId: "a", amount: 1000 }])).ledger, "pay")).toBe(3700);
  });

  test("N3 someone already owing on the purchase: what they owe is paid first, and only the rest grows their share out of yours", () => {
    const l = must(splitCustom(withSean(islandGrind()), "island", [{ person: ME, amount: -15365 }, { person: "sean", amount: -2000 }])).ledger;
    const out = must(paidBackFor(l, "sean-47", "sean", [{ rowId: "island", amount: 4700 }]));
    expect(labelsOf(out.ledger, "island").shares).toEqual([{ person: ME, amount: -12665 }, { person: "sean", amount: -4700 }]);
    expect(openOn(out.ledger, { rowId: "island", person: "sean" })).toBe(0);
    // Paying exactly what they owe on it just links it: the split stays as it was.
    const exact = must(paidBackFor(l, "sean-47", "sean", [{ rowId: "island", amount: 2000 }]));
    expect(labelsOf(exact.ledger, "island")).toEqual(labelsOf(l, "island"));
    expect(openOn(exact.ledger, { rowId: "island", person: "sean" })).toBe(0);
    // Up to what they owe plus your part, never more.
    expect(paidBackFor(l, "sean-47", "sean", [{ rowId: "island", amount: 17366 }])).toMatchObject({ ok: false, error: { code: "payment-over" } });
  });

  test("N3 a refunded purchase: what they already owe on it is linked; growing their share there is refused by name, never linked for less", () => {
    let l = withSean(ledgerOf([row({ id: "charge", amount: -10000 }), row({ id: "back", amount: 5000 }), row({ id: "pay", amount: 4700 })]));
    l = must(applyRefund(l, "back", "charge")).ledger;
    expect(paidBackFor(l, "pay", "sean", [{ rowId: "charge", amount: 4700 }])).toEqual({ ok: false, error: { code: "purchase-refunded", rowId: "charge", over: 4700 } });
    // Sean on half of it before the refund: he owes $25.00 after it, and a payback of that just links.
    let split = must(splitCustom(withSean(ledgerOf([row({ id: "charge", amount: -10000 }), row({ id: "back", amount: 5000 }), row({ id: "pay", amount: 4700 })])), "charge", [{ person: ME, amount: -5000 }, { person: "sean", amount: -5000 }])).ledger;
    split = must(applyRefund(split, "back", "charge")).ledger;
    expect(openOn(split, { rowId: "charge", person: "sean" })).toBe(2500);
    const paid = must(paidBackFor(split, "pay", "sean", [{ rowId: "charge", amount: 2500 }]));
    expect(openOn(paid.ledger, { rowId: "charge", person: "sean" })).toBe(0);
    expect(labelsOf(paid.ledger, "charge")).toEqual(labelsOf(split, "charge"));
    expect(paidBackFor(split, "pay", "sean", [{ rowId: "charge", amount: 2501 }])).toMatchObject({ ok: false, error: { code: "purchase-refunded", over: 1 } });
  });

  test("N3 what Sean owed before Tab: a payback can pay it, his own only, up to what's open", () => {
    const l = { ...withSean(islandGrind()), startingBalances: [{ id: "sb", person: "sean", amount: 3000, date: "2026-11-30" }, { id: "other", person: "alex", amount: 1000, date: "2026-11-30" }] };
    const out = must(paidBackFor(l, "sean-47", "sean", [{ startingBalanceId: "sb", amount: 3000 }, { rowId: "island", amount: 1700 }]));
    expect(openOn(out.ledger, { startingBalanceId: "sb" })).toBe(0);
    expect(leftOnPayment(out.ledger, "sean-47")).toBe(0);
    expect(paidBackFor(l, "sean-47", "sean", [{ startingBalanceId: "other", amount: 100 }])).toMatchObject({ ok: false, error: { code: "not-owed" } });
    expect(paidBackFor(l, "sean-47", "sean", [{ startingBalanceId: "sb", amount: 3001 }])).toMatchObject({ ok: false, error: { code: "share-over", over: 1 } });
  });

  test("N11 rule 4, random cases: shares always add up to the row, and links never exceed the payment", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 50_000 }), { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 1, max: 60_000 }),
        fc.array(fc.integer({ min: 1, max: 60_000 }), { minLength: 1, maxLength: 4 }),
        (charges, paid, asked) => {
          const rows = charges.map((c, i) => row({ id: `p${i}`, amount: -c }));
          const l = withSean(ledgerOf([...rows, row({ id: "pay", amount: paid })]));
          const picks = asked.slice(0, charges.length).map((amount, i) => ({ rowId: `p${i}`, amount }));
          const out = paidBackFor(l, "pay", "sean", picks);
          if (!out.ok) return;
          for (const r of rows) expect(labelsOf(out.value.ledger, r.id).shares.reduce((s, x) => s + x.amount, 0)).toBe(r.amount);
          expect(leftOnPayment(out.value.ledger, "pay")).toBeGreaterThanOrEqual(0);
          expect(check(out.value.ledger)).toEqual([]);
        },
      ),
    );
  });
});

describe("N. Paid me back another way", () => {
  const owing = () => {
    const l = ledgerOf([row({ id: "older", amount: -4000, postedDate: "2026-12-01" }), row({ id: "newer", amount: -6000, postedDate: "2026-12-05" })]);
    const a = must(splitCustom(l, "older", [{ person: ME, amount: -2000 }, { person: "alex", amount: -2000 }])).ledger;
    return must(splitCustom(a, "newer", [{ person: ME, amount: -3000 }, { person: "alex", amount: -3000 }])).ledger;
  };

  test("N7 covers their open shares oldest first, as cash pieces of one payment; again under its id replaces them", () => {
    const out = must(paidAnotherWay(owing(), "c1", "alex", 2500, UTC));
    expect(out.pieces).toEqual([
      { kind: "cash", share: { rowId: "older", person: "alex" }, amount: 2000, cashPaymentId: "c1" },
      { kind: "cash", share: { rowId: "newer", person: "alex" }, amount: 500, cashPaymentId: "c1" },
    ]);
    expect(personCard(out.ledger, "alex").owesYou).toBe(2500);
    const edited = must(paidAnotherWay(out.ledger, "c1", "alex", 1000, UTC));
    expect(edited.ledger.settlements).toEqual([{ kind: "cash", share: { rowId: "older", person: "alex" }, amount: 1000, cashPaymentId: "c1" }]);
    // Two payments on one share are two pieces, never merged.
    const second = must(paidAnotherWay(edited.ledger, "c2", "alex", 500, UTC));
    expect(second.ledger.settlements.filter((s) => s.kind === "cash")).toHaveLength(2);
  });

  test("N7 the shares you pick, in order; more than they owe, or someone else's share, is refused", () => {
    const out = must(paidAnotherWay(owing(), "c1", "alex", 3000, UTC, [{ rowId: "newer", person: "alex" }]));
    expect(openOn(out.ledger, { rowId: "newer", person: "alex" })).toBe(0);
    expect(openOn(out.ledger, { rowId: "older", person: "alex" })).toBe(2000);
    expect(paidAnotherWay(owing(), "c1", "alex", 5001, UTC)).toMatchObject({ ok: false, error: { code: "paid-over", over: 1 } });
    expect(paidAnotherWay(owing(), "c1", "sam", 100, UTC, [{ rowId: "newer", person: "alex" }])).toMatchObject({ ok: false, error: { code: "not-owed" } });
    expect(paidAnotherWay(owing(), "c1", "alex", 0, UTC)).toMatchObject({ ok: false, error: { code: "not-cents" } });
  });
});

describe("N. I covered it: what someone owes, on you", () => {
  // Alex owes $20.00 on the older purchase and $30.00 on the newer one, and $15.00 from before Tab.
  const owing = (): Ledger => {
    const l = ledgerOf([row({ id: "older", amount: -4000, postedDate: "2026-12-01" }), row({ id: "newer", amount: -6000, postedDate: "2026-12-05" })]);
    const a = must(splitCustom(l, "older", [{ person: ME, amount: -2000 }, { person: "alex", amount: -2000 }])).ledger;
    const b = must(splitCustom(a, "newer", [{ person: ME, amount: -3000 }, { person: "alex", amount: -3000 }])).ledger;
    return { ...b, startingBalances: [{ id: "before", person: "alex", amount: 1500, date: "2026-11-30" }] };
  };

  test("N18 covering moves exactly the covered cents into your spend and out of paid for others; owes you drops by the same; total paid never moves", () => {
    const before = owing();
    const out = must(onMeFor(before, "alex", 5000, UTC));
    const was = totals(before, { tz: UTC });
    const now = totals(out.ledger, { tz: UTC });
    expect(now.yourSpend - was.yourSpend).toBe(5000);
    expect(was.paidForOthers - now.paidForOthers).toBe(5000);
    expect(now.totalPaid).toBe(was.totalPaid);
    expect(personCard(before, "alex").owesYou - personCard(out.ledger, "alex").owesYou).toBe(5000);
    // The card's On me is what was covered; what they owed before Tab stays owed.
    expect(personCard(out.ledger, "alex")).toMatchObject({ onMe: 5000, owesYou: 1500 });
    // Each piece is the one On me settlement on its share (no other kind).
    expect(out.pieces.every((p) => p.kind === "onMe")).toBe(true);
    expect(check(out.ledger)).toEqual([]);
  });

  test("N18 a part covers their oldest shares first; picked shares in the order picked", () => {
    const out = must(onMeFor(owing(), "alex", 2500, UTC));
    expect(out.pieces).toEqual([
      { kind: "onMe", share: { rowId: "older", person: "alex" }, amount: 2000 },
      { kind: "onMe", share: { rowId: "newer", person: "alex" }, amount: 500 },
    ]);
    const picked = must(onMeFor(owing(), "alex", 3500, UTC, [{ rowId: "newer", person: "alex" }, { rowId: "older", person: "alex" }]));
    expect(picked.pieces).toEqual([
      { kind: "onMe", share: { rowId: "newer", person: "alex" }, amount: 3000 },
      { kind: "onMe", share: { rowId: "older", person: "alex" }, amount: 500 },
    ]);
    // On a share already partly on you, the piece adds to its one On me.
    const again = must(onMeFor(out.ledger, "alex", 1000, UTC));
    expect(again.ledger.settlements.filter((s) => s.kind === "onMe")).toEqual([
      { kind: "onMe", share: { rowId: "older", person: "alex" }, amount: 2000 },
      { kind: "onMe", share: { rowId: "newer", person: "alex" }, amount: 1500 },
    ]);
  });

  test("N18 what they owed before Tab can't be on you; more than their shares have open, someone else's share, or nothing, is refused", () => {
    // $50.00 open on purchases: the $15.00 from before Tab isn't reached oldest first, though it's older.
    expect(onMeFor(owing(), "alex", 5001, UTC)).toMatchObject({ ok: false, error: { code: "on-me-over", over: 1, picked: false } });
    expect(onMeFor(owing(), "alex", 100, UTC, [{ startingBalanceId: "before" }])).toMatchObject({ ok: false, error: { code: "starting-balance-not-on-me" } });
    expect(onMeFor(owing(), "alex", 3001, UTC, [{ rowId: "newer", person: "alex" }])).toMatchObject({ ok: false, error: { code: "on-me-over", over: 1, picked: true } });
    expect(onMeFor(owing(), "sam", 100, UTC, [{ rowId: "newer", person: "alex" }])).toMatchObject({ ok: false, error: { code: "not-owed" } });
    expect(onMeFor(owing(), "alex", 0, UTC)).toMatchObject({ ok: false, error: { code: "not-cents" } });
  });

  test("N18 random amounts: covering and paying another way spread the same way, and shares always add up", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 5000 }), (amount) => {
        const covered = must(onMeFor(owing(), "alex", amount, UTC));
        const paid = must(paidAnotherWay({ ...owing(), startingBalances: [] }, "c1", "alex", amount, UTC));
        expect(covered.pieces.map((p) => [p.share, p.amount])).toEqual(paid.pieces.map((p) => [p.share, p.amount]));
        expect(covered.pieces.reduce((sum, p) => sum + p.amount, 0)).toBe(amount);
        expect(check(covered.ledger)).toEqual([]);
      }),
    );
  });
});
