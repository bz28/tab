import { ME, removePerson, splitCustom, sum, type Ledger } from "@tab/ledger";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { centsInput } from "@/lib/money";

import { customSplit, putOnMe, removeTyped, spreadWords, type TypedSplit } from "./custom-split";

/** Custom amounts as typed (P2, P40, P41): the one model the Split sheet and the review card share. */

const names = { alex: "Alex Chen", sam: "Sam Park", jordan: "Jordan Lee" };
const ledgerWith = (amount: number): Ledger => ({
  rows: [{ id: "t", accountId: "sapphire", currency: "USD", name: "Ticketmaster", postedDate: "2026-12-10", pending: false, bankCategoryId: null, amount }],
  labels: {},
  people: [
    { id: "alex", name: "Alex Chen" },
    { id: "sam", name: "Sam Park" },
    { id: "jordan", name: "Jordan Lee" },
  ],
  startingBalances: [],
  settlements: [],
});
const typedFor = (amounts: Record<string, string>, pinned = false): TypedSplit => ({ members: [ME, ...Object.keys(amounts).filter((p) => p !== ME)], amounts, pinned });

describe("custom amounts as typed", () => {
  test("P2 yours is the rest as you type theirs: Alex $60 and Sam $40 on $200 leave you $100.00, adding up", async () => {
    const split = customSplit(-20000, typedFor({ alex: "60", sam: "40" }));
    expect(split).toEqual({
      shares: [
        { person: ME, amount: -10000 },
        { person: "alex", amount: -6000 },
        { person: "sam", amount: -4000 },
      ],
      rest: true,
      missing: null,
      left: 0,
    });
  });

  test("P40 typed yours: what's left to place, and Put it on me takes it, so it adds up", async () => {
    // The audit's case: Priya's $40 typed over an even split that you pinned; $9.96 left, on you in one tap.
    const typed = typedFor({ [ME]: "50.04", alex: "40", sam: "30.04" }, true);
    const split = customSplit(-13004, typed);
    expect(split.left).toBe(996);
    expect(split.rest).toBe(false);
    const fixed = customSplit(-13004, putOnMe(typed));
    expect(fixed.left).toBe(0);
    expect(fixed.shares.find((s) => s.person === ME)?.amount).toBe(-6000);
  });

  test("P2 others past what it cost: yours shows $0.00 and the rest is how far over", async () => {
    const split = customSplit(-20000, typedFor({ alex: "150", sam: "70" }));
    expect(split.shares[0]).toEqual({ person: ME, amount: 0 });
    expect(split.left).toBe(-2000);
  });

  test("P2 an amount that isn't dollars and cents is missing; yours never is while you're the rest", async () => {
    expect(customSplit(-20000, typedFor({ [ME]: "", alex: "abc", sam: "" })).missing).toBe("alex");
    expect(customSplit(-20000, typedFor({ [ME]: "", alex: "60" })).missing).toBeNull();
    expect(customSplit(-20000, typedFor({ [ME]: "", alex: "60" }, true)).missing).toBe(ME);
  });

  test("P2 P40 for any amounts typed: the shares, with you the rest or after Put it on me, add up exactly whenever nothing is left to place", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000_000 }), fc.array(fc.integer({ min: 0, max: 10_000_000 }), { minLength: 3, maxLength: 3 }), fc.boolean(), (cents, typed, pinned) => {
        const amounts = { [ME]: centsInput(typed[0] ?? 0), alex: centsInput(typed[1] ?? 0), sam: centsInput(typed[2] ?? 0) };
        for (const t of [typedFor(amounts, pinned), putOnMe(typedFor(amounts, pinned))]) {
          const split = customSplit(-cents, t);
          // What's left is exactly the row less the shares, and the shares save only when it's $0.
          expect(-cents - sum(split.shares.map((s) => s.amount)) + split.left).toBe(0);
          expect(splitCustom(ledgerWith(-cents), "t", split.shares).ok).toBe(split.left === 0);
          if (!t.pinned && (typed[1] ?? 0) + (typed[2] ?? 0) <= cents) expect(split.left).toBe(0);
        }
      }),
    );
  });

  test("P41 taking someone out while typing shows exactly what removePerson saves on that split, for any amounts", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 3, max: 10_000_000 }), fc.array(fc.nat(), { minLength: 3, maxLength: 3 }), fc.constantFrom("alex", "sam", "jordan"), (cents, seeds, person) => {
        const part = Math.floor(cents / 4);
        const amounts = { alex: centsInput((seeds[0] ?? 0) % (part + 1)), sam: centsInput((seeds[1] ?? 0) % (part + 1)), jordan: centsInput((seeds[2] ?? 0) % (part + 1)) };
        const typed = typedFor(amounts);
        const out = removeTyped(-cents, typed, person);
        if (!out) throw new Error("couldn't remove");
        // What it reports as after is exactly what the amounts show.
        expect(customSplit(-cents, out.typed).shares).toEqual(out.after);
        // The same split saved, then the person removed by the write path's own step.
        const saved = splitCustom(ledgerWith(-cents), "t", customSplit(-cents, typed).shares);
        if (!saved.ok) throw new Error("couldn't save");
        const removed = removePerson(saved.value.ledger, "t", person);
        if (!removed.ok) throw new Error("couldn't remove");
        const savedShares = removed.value.ledger.labels["t"]?.shares ?? [];
        const shown = customSplit(-cents, out.typed).shares;
        expect([...shown].sort((a, b) => a.person.localeCompare(b.person))).toEqual([...savedShares].sort((a, b) => a.person.localeCompare(b.person)));
        expect(sum(shown.map((s) => s.amount))).toBe(-cents);
      }),
    );
  });

  test("P41 amounts typed past the row: taking someone out says nothing it can't stand behind, and the words never differ from the amounts shown, for any amounts", async () => {
    // Alex $80 and Sam $40 on $100, you the rest ($0.00, $20.00 over). Sam out: Alex $100.00, you $0.00, no sentence.
    const over = removeTyped(-10000, typedFor({ alex: "80", sam: "40" }), "sam");
    expect(over?.after).toEqual([
      { person: ME, amount: 0 },
      { person: "alex", amount: -10000 },
    ]);
    expect(customSplit(-10000, over?.typed ?? typedFor({})).shares).toEqual(over?.after);
    expect(spreadWords("sam", over?.before ?? [], over?.after ?? [], names)).toBeNull();
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000 }), fc.array(fc.integer({ min: 0, max: 2_000_000 }), { minLength: 3, maxLength: 3 }), fc.boolean(), fc.constantFrom("alex", "sam", "jordan"), (cents, typed, pinned, person) => {
        const t = typedFor({ [ME]: centsInput(typed[0] ?? 0), alex: centsInput(typed[1] ?? 0), sam: centsInput(typed[2] ?? 0), jordan: "0" }, pinned);
        const out = removeTyped(-cents, t, person);
        if (!out) throw new Error("couldn't remove");
        expect(customSplit(-cents, out.typed).shares).toEqual(out.after);
        const words = spreadWords(person, out.before, out.after, names);
        // Words only when the split added up before and after; then the gains they name are the removed share exactly.
        if (words !== null) expect(sum(out.after.map((s) => s.amount))).toBe(sum(out.before.map((s) => s.amount)));
        if (sum(out.before.map((s) => s.amount)) === -cents && customSplit(-cents, t).left === 0) expect(sum(out.after.map((s) => s.amount))).toBe(-cents);
      }),
    );
  });

  test("P41 who a removed share went to, in words, read off the shares before and after", async () => {
    const before = [
      { person: ME, amount: -5004 },
      { person: "alex", amount: -4000 },
      { person: "sam", amount: -3004 },
    ];
    const after = [
      { person: ME, amount: -6506 },
      { person: "alex", amount: -5502 },
    ];
    expect(spreadWords("sam", before, after, names)).toBe("Sam Park's $30.04 spreads to Alex Chen and you, $15.02 each.");
    const odd = [
      { person: ME, amount: -6507 },
      { person: "alex", amount: -5501 },
    ];
    expect(spreadWords("sam", before, odd, names)).toBe("Sam Park's $30.04 spreads to Alex Chen ($15.01) and you ($15.03).");
    expect(spreadWords("sam", [...before.slice(0, 2), { person: "sam", amount: 0 }], before.slice(0, 2), names)).toBe("Sam Park's $0.00 share comes out.");
    expect(spreadWords("sam", before, [{ person: ME, amount: -12008 }], names)).toBe("Sam Park's $30.04 spreads to you.");
    // A sheet's lines (positive cents) read against a draft's shares (the row's sign): the same words.
    expect(spreadWords("sam", before, after.map((s) => ({ ...s, amount: -s.amount })), names)).toBe("Sam Park's $30.04 spreads to Alex Chen and you, $15.02 each.");
  });
});
