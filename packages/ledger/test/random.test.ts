import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  asIsType,
  canPayBack,
  mayBeAPerson,
  OWN_MONEY_MOVES,
  applyRefund,
  check,
  effectiveLabels,
  findRow,
  settlementCounts,
  indexLedger,
  openOn,
  openSharesOf,
  personCard,
  scanLedger,
  leftOnPayment,
  linkToShares,
  ME,
  onMe,
  owedOn,
  owedToYou,
  paidInCash,
  settledOn,
  setRestIsIncome,
  splitEven,
  sum,
  totals,
  purchaseDate,
  addsTo,
  COUNTED,
  countedIn,
  rowTotals,
  unlink,
  UTC,
  withMoneyLeft,
  type Ledger,
  type ShareRef,
} from "../src";
import { ledgerOf, row } from "./helpers";
import { ALL_ROWS, apply, CHARGES, day, invariants, maybeAmount, op, PAYMENTS, PEOPLE, people, pick, ref, soundBesidesDropped, start, value } from "./random-ledger";

describe("A. Money math", () => {
  test("A5 10,000 random splits, links and removals keep the four invariants", async () => {
    await fc.assert(
      fc.property(start, fc.array(op, { maxLength: 20 }), (l0, ops) => {
        let l = l0;
        invariants(l);
        for (const o of ops) {
          l = apply(l, o);
          invariants(l);
        }
      }),
      { numRuns: 10_000 },
    );
  }, 120_000);

  test("A5 unlinking right after linking restores the ledger exactly", async () => {
    await fc.assert(
      fc.property(start, fc.array(op, { maxLength: 10 }), pick(PAYMENTS), ref, (l0, ops, pay, share) => {
        const l = ops.reduce(apply, l0);
        const linked = linkToShares(l, pay, [{ share }]);
        if (!linked.ok || linked.value.links.length === 0) return;
        if (l.settlements.some((s) => s.kind === "link" && s.paymentRowId === pay)) {
          // Linking adds onto an existing link; unlink removes the whole link, so compare balances only from scratch.
          return;
        }
        expect(unlink(linked.value.ledger, pay, share).settlements).toEqual(l.settlements);
      }),
      { numRuns: 2_000 },
    );
  });
});

describe("P. Home's numbers open exactly their rows", () => {
  test("P30 2,000 random ledgers: each of Home's numbers is exactly what its rows add (rowTotals), in any range", async () => {
    await fc.assert(
      fc.property(start, fc.array(op, { maxLength: 15 }), (l0, ops) => {
        const l = ops.reduce(apply, l0);
        for (const range of [{ tz: UTC }, { from: "2026-12-10", to: "2026-12-20", tz: UTC }]) {
          const t = totals(l, range);
          const rows = l.rows.filter((r) => {
            const day = purchaseDate(r, UTC);
            return !r.removed && (range.from === undefined || day >= range.from) && (range.to === undefined || day <= range.to);
          });
          const of = (c: (typeof COUNTED)[number]) => sum(rows.map((r) => addsTo(rowTotals(l, r), c)));
          for (const c of COUNTED) expect(of(c)).toBe(countedIn(t, c));
        }
      }),
      { numRuns: 2_000 },
    );
  });
});

describe("E11 the checks read one index of the ledger", () => {
  test("E11 indexLedger answers exactly as findRow, refundsOf, settledOn, owedOn and leftOnPayment do by scanning", async () => {
    await fc.assert(
      fc.property(start, fc.array(op, { maxLength: 20 }), (l0, ops) => {
        const l = ops.reduce(apply, l0);
        const at = indexLedger(l);
        for (const id of [...ALL_ROWS, "nowhere"]) {
          expect(at.row(id)).toBe(findRow(l, id));
          expect(at.refundsOf(id)).toEqual(l.rows.filter((r) => !r.removed && l.labels[r.id]?.type === "Refund" && l.labels[r.id]?.refundOf === id));
          const row = findRow(l, id);
          if (row) expect(row.amount - at.linkedFrom(id)).toBe(leftOnPayment(l, id));
        }
        const refs: ShareRef[] = [...PEOPLE.flatMap((person) => [...CHARGES, "posted", ...PAYMENTS].map((rowId) => ({ rowId, person }))), { startingBalanceId: "start" }];
        for (const ref of refs) {
          expect(at.settledOn(ref)).toBe(settledOn(l, ref));
          expect(owedOn(l, ref, at)).toBe(owedOn(l, ref));
          expect(openOn(l, ref, at)).toBe(openOn(l, ref));
        }
        // A person's open shares, oldest first, and their card: through the index, as by scanning.
        for (const person of PEOPLE) {
          expect(openSharesOf(l, person, UTC, at)).toEqual(openSharesOf(l, person, UTC, scanLedger(l)));
          expect(personCard(l, person, at)).toEqual(personCard(l, person, scanLedger(l)));
        }
      }),
      { numRuns: 2_000 },
    );
    // 2,000 random ledgers, each asked every question both ways: seconds, not the default 5.
  }, 20_000);

  test("E11 checking a ledger reads its rows a few times over, never once per row: 2,000 rows, with refunds and links", () => {
    const n = 2_000;
    const rows = Array.from({ length: n }, (_, i) => row({ id: `r${i}`, amount: i % 4 === 3 ? 1_000 : -2_000, postedDate: "2026-12-10" }));
    let l = ledgerOf(rows);
    // Every fourth row is money in: a refund of the charge before it, or a payback linked to Alex's half of it.
    for (let i = 3; i < n; i += 4) {
      l = value(splitEven(l, `r${i - 1}`, [ME, "alex"]), l);
      l = i % 8 === 3 ? value(applyRefund(l, `r${i}`, `r${i - 1}`), l) : value(linkToShares(l, `r${i}`, [{ share: { rowId: `r${i - 1}`, person: "alex" } }]), l);
    }
    expect(Object.values(l.labels).filter((x) => x.type === "Refund").length).toBe(n / 8);
    expect(l.settlements.length).toBe(n / 8);
    // Count every read of a row by position: scanning every row for every row would be millions.
    let reads = 0;
    const counted = new Proxy(l.rows, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    expect(check({ ...l, rows: counted })).toEqual([]);
    expect(reads).toBeLessThan(10 * n);
  });
});

describe("G15 G16 G18 random rows from before your start date", () => {
  const WORDS = [undefined, "INCOME", "INCOME_WAGES", "TRANSFER_IN", "TRANSFER_IN_ACCOUNT_TRANSFER", "TRANSFER_OUT_ACCOUNT_TRANSFER", "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "TRANSFER_IN_SAVINGS", "FOOD_AND_DRINK", "FOOD_AND_DRINK_COFFEE", "GENERAL_MERCHANDISE", "LOAN_PAYMENTS_OTHER_PAYMENT", "LOAN_DISBURSEMENTS_CASH_ADVANCES", "ENTERTAINMENT_CASINOS_AND_GAMBLING", "OTHER"] as const;
  const oldRow = fc.record({
    amount: fc.integer({ min: -500000, max: 500000 }).filter((a) => a !== 0),
    primary: pick(WORDS),
    detail: pick(WORDS),
    beforeTab: fc.boolean(),
    venmo: fc.boolean(),
  });

  test("untouched, none waits to be linked; money out is main's; the start date changes only money that could be a person", async () => {
    await fc.assert(
      fc.property(fc.array(oldRow, { minLength: 1, maxLength: 12 }), (specs) => {
        const rows = specs.map((x, i) =>
          row({ id: `r${i}`, amount: x.amount, beforeTab: x.beforeTab, ...(x.venmo ? { accountKind: "venmo" as const } : {}), ...(x.primary ? { bankCategory: x.primary } : {}), ...(x.detail ? { bankDetail: x.detail } : {}) }),
        );
        const l = ledgerOf(rows);
        const left = new Set(withMoneyLeft(l).map((m) => m.rowId));
        for (const r of rows) {
          // Old money in that could be a person stays linkable by hand.
          if (r.beforeTab && mayBeAPerson(r)) expect(canPayBack(l, r)).toBe(true);
          if (r.beforeTab) {
            expect(asIsType(r)).not.toBe("Payback");
            expect(left.has(r.id)).toBe(false);
          } else if (asIsType(r) === "Payback") {
            expect(left.has(r.id)).toBe(true);
          }
          // Money out is main's rule whatever the date or words: a Transfer only for your own money moving.
          if (r.amount < 0) expect(asIsType(r)).toBe(r.bankDetail !== undefined && OWN_MONEY_MOVES.includes(r.bankDetail) ? "Transfer" : "Spending");
          // The start date changes only money in that could be a person.
          if (!mayBeAPerson(r)) expect(asIsType({ ...r, beforeTab: !r.beforeTab })).toBe(asIsType(r));
        }
        // Untouched rows are all yours: what you paid is your spend, and nobody owes you.
        const t = totals(l, { tz: UTC });
        expect(t.totalPaid).toBe(t.yourSpend);
        expect(t.paidForOthers).toBe(0);
        expect(owedToYou(l).total).toBe(0);
        expect(check(l)).toEqual([]);
      }),
    );
  });
});

describe("Q. Rows you add (option A)", () => {
  /** What happens to a row you added: who it's for, paybacks linked to it, cash or on me on its shares, and, if it's money in, what it pays back. */
  const onAdded = fc.oneof(
    fc.record({ k: fc.constant("even"), people }),
    fc.record({ k: fc.constant("linkTo"), pay: pick(PAYMENTS), person: pick(PEOPLE), amount: maybeAmount }),
    fc.record({ k: fc.constant("cash"), person: pick(PEOPLE), amount: maybeAmount }),
    fc.record({ k: fc.constant("onMe"), person: pick(PEOPLE), amount: maybeAmount }),
    fc.record({ k: fc.constant("unlink"), pay: pick(PAYMENTS), person: pick(PEOPLE) }),
    fc.record({ k: fc.constant("pays"), picks: fc.array(fc.record({ share: ref, amount: maybeAmount }), { maxLength: 3 }) }),
    fc.record({ k: fc.constant("rest"), on: fc.boolean() }),
  );
  type OnAdded = typeof onAdded extends fc.Arbitrary<infer T> ? T : never;
  function applyAdded(l: Ledger, o: OnAdded): Ledger {
    const share = (person: string) => ({ rowId: "added", person });
    switch (o.k) {
      case "even":
        return value(splitEven(l, "added", o.people), l);
      case "linkTo": {
        // Linking from money in that isn't a Payback yet would retype that bank row too (a refund stops being one): not this row's doing.
        const pay = findRow(l, o.pay);
        if (!pay || effectiveLabels(l, pay).type !== "Payback") return l;
        return value(linkToShares(l, o.pay, [{ share: share(o.person), amount: o.amount }]), l);
      }
      case "cash":
        return value(paidInCash(l, share(o.person), o.amount), l);
      case "onMe":
        return value(onMe(l, share(o.person), o.amount), l);
      case "unlink":
        return unlink(l, o.pay, share(o.person));
      case "pays":
        return value(linkToShares(l, "added", o.picks), l);
      case "rest":
        return value(setRestIsIncome(l, "added", o.on), l);
    }
  }
  const spendOf = (t: ReturnType<typeof totals>) => ({
    yourSpend: t.yourSpend,
    totalPaid: t.totalPaid,
    paidForOthers: t.paidForOthers,
    byCategory: t.yourSpendByCategory,
    pending: t.pending,
  });

  test("Q2 2,000 random ledgers: adding a row (split, linked, paid in cash, on me, or paying shares back) never changes your spend or total paid", async () => {
    await fc.assert(
      fc.property(
        start,
        fc.array(op, { maxLength: 12 }),
        fc.integer({ min: -100000, max: 100000 }).filter((a) => a !== 0),
        day,
        fc.array(onAdded, { maxLength: 8 }),
        (l0, ops, amount, date, after) => {
          const l = ops.reduce(apply, l0);
          const added = { ...row({ id: "added", amount, postedDate: date, bankCategoryId: "restaurants" }), accountId: null, added: { how: "Cash" } };
          const withAdded = after.reduce(applyAdded, { ...l, rows: [...l.rows, added] });
          for (const range of [{ tz: UTC }, { from: "2026-12-10", to: "2026-12-20", tz: UTC }]) {
            expect(spendOf(totals(withAdded, range))).toEqual(spendOf(totals(l, range)));
          }
          // The money rules hold, and it adds nothing to any of Home's numbers.
          expect(soundBesidesDropped(withAdded)).toEqual([]);
          for (const c of COUNTED) expect(addsTo(rowTotals(withAdded, added), c)).toBe(0);
          // Owed to you counts other people's shares of it: paid for others + their shares of rows you added + starting − paid back.
          const all = totals(withAdded, { tz: UTC });
          const theirs = sum(
            (withAdded.labels.added?.shares ?? []).filter((s) => s.person !== ME && s.amount < 0).map((s) => -s.amount),
          ) - sum(withAdded.settlements.filter((s) => s.kind === "onMe" && "rowId" in s.share && s.share.rowId === "added").map((s) => s.amount));
          const paidBack = sum(withAdded.settlements.filter((s) => s.kind !== "onMe" && settlementCounts(s, (id) => findRow(withAdded, id))).map((s) => s.amount));
          const starting = sum(withAdded.startingBalances.map((b) => b.amount));
          expect(owedToYou(withAdded).total).toBe(all.paidForOthers + theirs + starting - paidBack);
        },
      ),
      { numRuns: 2_000 },
    );
  });
});
