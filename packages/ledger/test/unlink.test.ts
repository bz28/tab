import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  carryOver,
  check,
  leftOnPayment,
  linkToShares,
  ME,
  openOn,
  owedToYou,
  paidBackFor,
  removePerson,
  splitCustom,
  splitEven,
  takeBack,
  totals,
  unlink,
  UTC,
  withoutStaleMarks,
  type Ledger,
} from "../src";
import { labelsOf, ledgerOf, must, row } from "./helpers";

// Pietro's Pizzeria −$60.00 on your card; Sam's Venmo +$20.00 says what it paid for.
const pietros = (extra: Parameters<typeof row>[0][] = []): Ledger =>
  ledgerOf([row({ id: "pietros", amount: -6000, name: "Pietro's Pizzeria" }), row({ id: "sam-20", amount: 2000, name: "Sam Park" }), ...extra.map(row)]);
const samPaysFor = (l: Ledger, amount = 2000, payment = "sam-20") => must(paidBackFor(l, payment, "sam", [{ rowId: "pietros", amount }])).ledger;
const sam = { rowId: "pietros", person: "sam" };

describe("O. Undoing a link", () => {
  test("O1 Sam wasn't in Pietro's: taking back the share his payback made puts everything exactly as it was", () => {
    const before = pietros();
    const paid = samPaysFor(before);
    expect(labelsOf(paid, "pietros").shares).toEqual([
      { person: ME, amount: -4000 },
      { person: "sam", amount: -2000, madeBy: "sam-20" },
    ]);
    const back = must(takeBack(paid, "sam-20", sam));
    expect(labelsOf(back.ledger, "pietros").shares).toEqual([{ person: ME, amount: -6000 }]);
    expect(back.ledger.settlements).toEqual([]);
    expect(back.loose).toEqual([]);
    expect(leftOnPayment(back.ledger, "sam-20")).toBe(2000);
    expect(owedToYou(back.ledger)).toEqual(owedToYou(before));
    expect(totals(back.ledger, { tz: UTC }).yourSpend).toBe(totals(before, { tz: UTC }).yourSpend);
    expect(check(back.ledger)).toEqual([]);
  });

  test("O1 just unlink: Sam's share stays and he owes it, now simply his (the mark goes)", () => {
    const paid = samPaysFor(pietros());
    const out = unlink(paid, "sam-20", sam);
    expect(labelsOf(out, "pietros").shares).toEqual([
      { person: ME, amount: -4000 },
      { person: "sam", amount: -2000 },
    ]);
    expect(openOn(out, sam)).toBe(2000);
    // Nothing made it now, so it can't be taken back with that payment.
    expect(takeBack(out, "sam-20", sam)).toEqual({ ok: false, error: { code: "not-made-by", rowId: "sam-20" } });
  });

  test("O2 on a split with Alex: what Sam's share took comes back to you, and Alex never pays more", () => {
    const l = must(splitEven(pietros(), "pietros", [ME, "alex"])).ledger;
    const paid = samPaysFor(l);
    expect(labelsOf(paid, "pietros").shares).toEqual([
      { person: ME, amount: -1000 },
      { person: "alex", amount: -3000 },
      { person: "sam", amount: -2000, madeBy: "sam-20" },
    ]);
    const back = must(takeBack(paid, "sam-20", sam)).ledger;
    expect(labelsOf(back, "pietros").shares).toEqual([
      { person: ME, amount: -3000 },
      { person: "alex", amount: -3000 },
    ]);
    // Removing Sam the ordinary way would have spread his $20 over you and Alex: Alex $40.
    expect(labelsOf(must(removePerson(paid, "pietros", "sam")).ledger, "pietros").shares.find((s) => s.person === "alex")?.amount).toBe(-4000);
    expect(check(back)).toEqual([]);
  });

  test("O2 an even split you made with Sam on it re-splits evenly among everyone left", () => {
    const paid = samPaysFor(pietros());
    const even = must(splitEven(paid, "pietros", [ME, "alex", "sam"])).ledger;
    expect(labelsOf(even, "pietros").shares.find((s) => s.person === "sam")?.madeBy).toBe("sam-20");
    const back = must(takeBack(even, "sam-20", sam)).ledger;
    expect(labelsOf(back, "pietros")).toMatchObject({ mode: "even", shares: [{ person: ME, amount: -3000 }, { person: "alex", amount: -3000 }] });
  });

  test("O3 only a share the payment made: a share Sam already had (his payback grew it), or another payment's, is never taken back", () => {
    const had = must(splitCustom(pietros(), "pietros", [{ person: ME, amount: -5000 }, { person: "sam", amount: -1000 }])).ledger;
    const grown = samPaysFor(had);
    expect(labelsOf(grown, "pietros").shares).toEqual([
      { person: ME, amount: -4000 },
      { person: "sam", amount: -2000 },
    ]);
    expect(takeBack(grown, "sam-20", sam)).toMatchObject({ ok: false, error: { code: "not-made-by" } });
    // Another payment from Sam linked to the share his first one made: unlinking that one keeps the mark.
    // (His $15.00 made the share; you then made it $20.00, and his second payment covers the rest.)
    const paid = samPaysFor(pietros([{ id: "sam-5", amount: 500, name: "Sam Park" }]), 1500);
    const bigger = must(splitCustom(paid, "pietros", [{ person: ME, amount: -4000 }, { person: "sam", amount: -2000 }])).ledger;
    const second = must(linkToShares(bigger, "sam-5", [{ share: sam, amount: 500 }])).ledger;
    expect(takeBack(second, "sam-5", sam)).toMatchObject({ ok: false, error: { code: "not-made-by" } });
    expect(labelsOf(unlink(second, "sam-5", sam), "pietros").shares.find((s) => s.person === "sam")?.madeBy).toBe("sam-20");
    // Taking back the first: the second's link to the share comes loose, to be linked again.
    const back = must(takeBack(second, "sam-20", sam));
    expect(back.loose).toEqual([{ kind: "link", paymentRowId: "sam-5", share: sam, amount: 500 }]);
    expect(labelsOf(back.ledger, "pietros").shares).toEqual([{ person: ME, amount: -6000 }]);
  });

  test("O4 the mark stays with Sam's share whatever else changes on the row, and follows the payment when it posts", () => {
    const paid = samPaysFor(pietros());
    // Jordan added and taken off again, Alex's own payback on the same purchase.
    const custom = must(splitCustom(paid, "pietros", [{ person: ME, amount: -3000 }, { person: "sam", amount: -2000 }, { person: "jordan", amount: -1000 }])).ledger;
    const removed = must(removePerson(custom, "pietros", "jordan")).ledger;
    expect(labelsOf(removed, "pietros").shares.find((s) => s.person === "sam")?.madeBy).toBe("sam-20");
    const alex = must(paidBackFor({ ...removed, rows: [...removed.rows, row({ id: "alex-10", amount: 1000 })] }, "alex-10", "alex", [{ rowId: "pietros", amount: 1000 }])).ledger;
    expect(labelsOf(alex, "pietros").shares.map((s) => [s.person, s.madeBy])).toEqual([
      [ME, undefined],
      ["sam", "sam-20"],
      ["alex", "alex-10"],
    ]);
    // The purchase posts (a pending charge, now the bank's final row): the mark moves with its labels.
    const pending = samPaysFor(pietros([{ id: "pietros-posted", amount: -6000, name: "Pietro's Pizzeria" }]));
    const posted = must(carryOver(pending, "pietros", "pietros-posted")).ledger;
    expect(labelsOf(posted, "pietros-posted").shares.find((s) => s.person === "sam")?.madeBy).toBe("sam-20");
    // Sam's Venmo posts: the share names the posted payment, so unlinking that asks as before.
    const moved = must(carryOver(samPaysFor(pietros([{ id: "sam-20-posted", amount: 2000, name: "Sam Park" }])), "sam-20", "sam-20-posted")).ledger;
    expect(labelsOf(moved, "pietros").shares.find((s) => s.person === "sam")?.madeBy).toBe("sam-20-posted");
    expect(must(takeBack(moved, "sam-20-posted", { rowId: "pietros", person: "sam" })).ledger.settlements).toEqual([]);
  });

  test("O1 random purchases, splits and paybacks: taking back the share a payback made leaves every balance and total as before it", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 2, max: 100_000 }), fc.boolean(), fc.nat(), (cost, withAlex, pick) => {
        let l = pietros();
        l = { ...l, rows: l.rows.map((r) => (r.id === "pietros" ? { ...r, amount: -cost } : r.id === "sam-20" ? { ...r, amount: cost } : r)) };
        if (withAlex) l = must(splitEven(l, "pietros", [ME, "alex"])).ledger;
        const yours = -(labelsOf(l, "pietros").shares.find((s) => s.person === ME)?.amount ?? 0);
        if (yours < 1) return;
        const amount = 1 + (pick % yours);
        const paid = must(paidBackFor(l, "sam-20", "sam", [{ rowId: "pietros", amount }])).ledger;
        const back = must(takeBack(paid, "sam-20", sam)).ledger;
        expect(labelsOf(back, "pietros").shares.map((s) => [s.person, s.amount])).toEqual(labelsOf(l, "pietros").shares.map((s) => [s.person, s.amount]));
        expect(owedToYou(back)).toEqual(owedToYou(l));
        expect(totals(back, { tz: UTC })).toEqual(totals(l, { tz: UTC }));
        expect(leftOnPayment(back, "sam-20")).toBe(cost);
        expect(check(back)).toEqual([]);
      }),
    );
  });

  test("O12 a mark holds only while its link does: any way the link goes, the share is simply theirs", () => {
    const paid = samPaysFor(pietros());
    // The link dropped some other way than unlink (a new type, a refund): the mark goes with it.
    const dropped = withoutStaleMarks({ ...paid, settlements: [] });
    expect(labelsOf(dropped, "pietros").shares.find((s) => s.person === "sam")).toEqual({ person: "sam", amount: -2000 });
    // While the link is there, nothing changes (the same ledger back).
    expect(withoutStaleMarks(paid)).toBe(paid);
  });
});
