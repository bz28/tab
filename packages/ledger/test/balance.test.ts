import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { check, leftToPlace, ME, removePerson, restOnMe, sharesWithout, splitCustom, splitEven, sum, type Share } from "../src";
import { labelsOf, ledgerOf, must, row } from "./helpers";

/**
 * Splits that add up by themselves (P2, P40, P41): you take the rest, what's
 * left to place is one measure, and taking someone out is one rule the
 * Split sheet shows and `removePerson` saves. Random cases with fast-check:
 * shares always sum exactly to the row (rule 4).
 */

const OTHERS = ["alex", "sam", "jordan"] as const;
const rowCents = fc.integer({ min: 1, max: 5_000_000 });
const sign = fc.constantFrom(-1, 1);
/** Someone's typed share: usually inside the row, sometimes past it. */
const typed = (max: number) => fc.integer({ min: 0, max: max * 2 });

describe("P. Splits that add up", () => {
  test("P2 you take the rest: for any amounts typed for the others, the shares add up exactly to the row, and nothing is left to place", async () => {
    await fc.assert(
      fc.property(rowCents, sign, fc.subarray([...OTHERS], { minLength: 1 }), fc.array(fc.nat(), { minLength: 3, maxLength: 3 }), (cents, s, people, seeds) => {
        const amount = s * cents;
        const others: Share[] = people.map((person, i) => ({ person, amount: s * ((seeds[i] ?? 0) % (cents + 1)) }));
        const shares = restOnMe(amount, others);
        expect(sum(shares.map((x) => x.amount))).toBe(amount);
        expect(leftToPlace(amount, shares)).toBe(0);
        // Yours is never taken from anyone else: theirs stand as typed.
        expect(shares.slice(1)).toEqual(others);
      }),
    );
  });

  test("P40 what's left to place: above $0 short, below $0 over, in the row's own direction, and it's exactly what customShares refuses", async () => {
    expect(leftToPlace(-20000, [{ person: ME, amount: -10000 }, { person: "alex", amount: -6000 }])).toBe(4000);
    expect(leftToPlace(-20000, [{ person: ME, amount: -10000 }, { person: "alex", amount: -12000 }])).toBe(-2000);
    expect(leftToPlace(5000, [{ person: "alex", amount: 2000 }])).toBe(3000);
    await fc.assert(
      fc.property(rowCents, sign, fc.array(typed(5_000_000), { minLength: 1, maxLength: 4 }), (cents, s, amounts) => {
        const amount = s * cents;
        const shares: Share[] = amounts.map((a, i) => ({ person: i === 0 ? ME : (OTHERS[i - 1] ?? "alex"), amount: s * a }));
        const left = leftToPlace(amount, shares);
        // Putting what's left on you always lands exactly on the row.
        const mine = shares[0]?.amount ?? 0;
        const onMe = [{ person: ME, amount: mine + s * left }, ...shares.slice(1)];
        expect(sum(onMe.map((x) => x.amount))).toBe(amount);
        const saved = splitCustom(ledgerOf([row({ id: "t", amount })]), "t", shares);
        if (left === 0) expect(saved.ok).toBe(true);
        else expect(saved).toMatchObject({ ok: false, error: { code: "custom-gap", short: left > 0 } });
      }),
    );
  });

  test("P41 taking someone out: the Split sheet's preview (sharesWithout) is exactly what removePerson saves, and it always adds up", async () => {
    await fc.assert(
      fc.property(
        rowCents,
        fc.subarray([...OTHERS], { minLength: 1 }),
        fc.boolean(),
        fc.array(fc.nat(), { minLength: 3, maxLength: 3 }),
        fc.nat(),
        (cents, people, custom, seeds, at) => {
          const amount = -cents;
          const base = ledgerOf([row({ id: "t", amount })]);
          const everyone = [ME, ...people];
          const ledger = custom
            ? must(splitCustom(base, "t", restOnMe(amount, people.map((person, i) => ({ person, amount: -((seeds[i] ?? 0) % (Math.floor(cents / everyone.length) + 1)) }))))).ledger
            : must(splitEven(base, "t", everyone)).ledger;
          const labels = labelsOf(ledger, "t");
          const person = people[at % people.length] ?? "alex";
          const shown = must(sharesWithout(amount, labels.mode, labels.shares, person));
          const saved = must(removePerson(ledger, "t", person)).ledger;
          expect(labelsOf(saved, "t").shares).toEqual(shown);
          expect(sum(shown.map((x) => x.amount))).toBe(amount);
          expect(shown.some((x) => x.person === person)).toBe(false);
          expect(check(saved)).toEqual([]);
        },
      ),
    );
  });

  test("P41 the last one left can't come out, and someone not in it isn't found", async () => {
    expect(sharesWithout(-100, "even", [{ person: ME, amount: -100 }], ME)).toMatchObject({ ok: false, error: { code: "last-person" } });
    expect(sharesWithout(-100, "even", [{ person: ME, amount: -100 }], "sam")).toMatchObject({ ok: false, error: { code: "not-found" } });
  });
});
