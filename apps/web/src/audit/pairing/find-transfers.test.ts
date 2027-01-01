import { findTransfers, possibleMatches, type Account, type Row } from "@tab/ledger";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

/** Audit: findTransfers over random rows. Pairs are one-to-one and only where each side has exactly one match; every other matched row is a tie. */
const ACCOUNTS: Account[] = [
  { id: "chk", name: "Chase Checking", mask: "0193", kind: "checking" },
  { id: "card", name: "Sapphire", mask: "4821", kind: "credit" },
  { id: "card2", name: "Freedom", mask: "8811", kind: "credit" },
  { id: "ven", name: "Venmo", mask: null, kind: "venmo" },
];
const NAMES: Record<string, string[]> = {
  chk: ["VENMO PAYMENT", "VENMO CASHOUT", "Payment to Chase card ending 4821", "CHASE CREDIT CRD AUTOPAY 8811", "Zelle payment to Alex", "Whole Foods"],
  card: ["Payment Thank You", "AUTOPAY PAYMENT", "Sushi"],
  card2: ["Payment Thank You"],
  ven: ["Alex Chen", "Standard transfer to Chase", "Added money", "Sam Park"],
};
const arbRow = (i: number) =>
  fc.record({ acct: fc.constantFrom("chk", "card", "card2", "ven"), n: fc.nat(5), amt: fc.constantFrom(3200, 8200, 50000), sign: fc.boolean(), day: fc.integer({ min: 1, max: 9 }), pending: fc.boolean({ depthSize: "small" }) }).map(
    ({ acct, n, amt, sign, day, pending }): Row => {
      const names = NAMES[acct]!;
      return { id: `r${i}`, accountId: acct, amount: sign ? amt : -amt, currency: "USD", name: names[n % names.length]!, postedDate: `2026-12-0${day}`, pending: pending && n === 0, bankCategoryId: null };
    },
  );
const arbRows = fc.integer({ min: 2, max: 12 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => arbRow(i))));

describe("audit: findTransfers", () => {
  test("pairs are one-to-one, only between rows with exactly one match; the rest are ties", () => {
    fc.assert(
      fc.property(arbRows, (rows) => {
        const input = { rows, accounts: ACCOUNTS, labels: {}, settlements: [], pairs: {}, apart: {} };
        const matches = possibleMatches(input);
        const { pairs, ties } = findTransfers(input);
        const count = new Map<string, Set<string>>();
        for (const m of matches) {
          count.set(m.hidden, new Set([...(count.get(m.hidden) ?? []), m.counted]));
          count.set(m.counted, new Set([...(count.get(m.counted) ?? []), m.hidden]));
        }
        const used = pairs.flatMap((p) => [p.hidden, p.counted]);
        expect(new Set(used).size).toBe(used.length);
        for (const p of pairs) {
          expect(count.get(p.hidden)?.size).toBe(1);
          expect(count.get(p.counted)?.size).toBe(1);
          const h = rows.find((r) => r.id === p.hidden)!;
          const c = rows.find((r) => r.id === p.counted)!;
          expect(Math.abs(h.amount)).toBe(Math.abs(c.amount));
          expect(h.pending || c.pending).toBe(false);
        }
        for (const [id, set] of count) if (set.size > 1) expect(ties[id]?.length).toBe(set.size);
        for (const id of Object.keys(ties)) expect((count.get(id)?.size ?? 0) > 1).toBe(true);
      }),
      { numRuns: 20000 },
    );
  });
});
