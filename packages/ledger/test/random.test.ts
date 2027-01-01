import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  addPerson,
  asIsType,
  canPayBack,
  mayBeAPerson,
  OWN_MONEY_MOVES,
  applyRefund,
  carryOver,
  check,
  effectiveLabels,
  findRow,
  settlementCounts,
  refundsOf,
  indexLedger,
  openOn,
  openSharesOf,
  personCard,
  scanLedger,
  leftOnPayment,
  linkToPerson,
  linkToShares,
  ME,
  notPayback,
  onMe,
  owedOn,
  owedToYou,
  paidInCash,
  removePerson,
  settledOn,
  setRestIsIncome,
  splitCustom,
  splitEven,
  sum,
  totals,
  purchaseDate,
  addsTo,
  COUNTED,
  countedIn,
  rowTotals,
  unlink,
  unsettle,
  UTC,
  withMoneyLeft,
  type Ledger,
  type Result,
  type ShareRef,
} from "../src";
import { ledgerOf, row } from "./helpers";

const PEOPLE = [ME, "alex", "sam", "jordan"];
const CHARGES = ["c0", "c1", "c2", "pending"];
const PAYMENTS = ["p0", "p1", "p2", "pendingPay"];
const ALL_ROWS = [...CHARGES, "posted", ...PAYMENTS, "postedPay"];

const cents = (max: number) => fc.integer({ min: 1, max });
const day = fc.integer({ min: 1, max: 28 }).map((d) => `2026-12-${String(d).padStart(2, "0")}`);
const pick = <T>(xs: readonly T[]) => fc.constantFrom(...xs);
const people = fc.subarray(PEOPLE, { minLength: 1 });
const ref: fc.Arbitrary<ShareRef> = fc.oneof(
  fc.record({ rowId: pick([...CHARGES, "posted"]), person: pick(PEOPLE) }),
  fc.constant({ startingBalanceId: "start" }),
);

// Half the time leave the amount out, so the ledger fills it in.
const maybeAmount = fc.oneof(fc.constant(undefined), fc.nat(30000));

const op = fc.oneof(
  fc.record({ k: fc.constant("even"), row: pick(ALL_ROWS), people }),
  fc.record({ k: fc.constant("custom"), row: pick(ALL_ROWS), people, weights: fc.array(fc.nat(1000), { minLength: 4, maxLength: 4 }) }),
  fc.record({ k: fc.constant("add"), row: pick(ALL_ROWS), person: pick(PEOPLE) }),
  fc.record({ k: fc.constant("remove"), row: pick(ALL_ROWS), person: pick(PEOPLE) }),
  fc.record({ k: fc.constant("link"), pay: pick(ALL_ROWS), picks: fc.array(fc.record({ share: ref, amount: maybeAmount }), { maxLength: 4 }) }),
  fc.record({ k: fc.constant("linkPerson"), pay: pick(PAYMENTS), person: pick(PEOPLE), amount: maybeAmount }),
  fc.record({ k: fc.constant("cash"), share: ref, amount: maybeAmount }),
  fc.record({ k: fc.constant("onMe"), share: ref, amount: maybeAmount }),
  fc.record({ k: fc.constant("unlink"), pay: pick(PAYMENTS), share: ref }),
  fc.record({ k: fc.constant("unsettle"), kind: pick(["cash", "onMe"] as const), share: ref }),
  fc.record({ k: fc.constant("refund"), refund: pick(PAYMENTS), of: pick(CHARGES) }),
  fc.record({ k: fc.constant("post"), pending: pick(["pending", "pendingPay"] as const), dropFirst: fc.boolean() }),
  // The bank drops a row and never sends it again (a pending charge that never posts, a reversed Zelle).
  fc.record({ k: fc.constant("drop"), row: pick(ALL_ROWS) }),
  fc.record({ k: fc.constant("rest"), pay: pick(PAYMENTS), on: fc.boolean() }),
  fc.record({ k: fc.constant("notPayback"), pay: pick(PAYMENTS) }),
);
type Op = typeof op extends fc.Arbitrary<infer T> ? T : never;

const start = fc
  .record({
    charges: fc.array(fc.tuple(cents(100000), day), { minLength: 4, maxLength: 4 }),
    posted: cents(100000),
    payments: fc.array(fc.tuple(cents(60000), day), { minLength: 4, maxLength: 4 }),
    postedPay: cents(60000),
    startingBalance: cents(20000),
    // Sometimes a charge starts untouched (no labels at all), as rows from the bank do.
    splits: fc.array(fc.option(people, { nil: undefined }), { minLength: 4, maxLength: 4 }),
  })
  .map(({ charges, posted, payments, postedPay, startingBalance, splits }): Ledger => {
    const l0: Ledger = {
    ...ledgerOf([
      ...CHARGES.map((id, i) => row({ id, amount: -(charges[i]?.[0] ?? 1), postedDate: charges[i]?.[1] ?? "2026-12-01", pending: id === "pending" })),
      row({ id: "posted", amount: -posted, postedDate: "2026-12-29" }),
      ...PAYMENTS.map((id, i) => row({ id, amount: payments[i]?.[0] ?? 1, postedDate: payments[i]?.[1] ?? "2026-12-01", pending: id === "pendingPay" })),
      row({ id: "postedPay", amount: postedPay, postedDate: "2026-12-29" }),
    ]),
    startingBalances: [{ id: "start", person: "alex", amount: startingBalance, date: "2026-11-30" }],
    };
    // Start with every charge split, so links and settlements have shares to land on.
    return CHARGES.reduce((l, id, i) => {
      const split = splits[i];
      return split ? value(splitEven(l, id, split), l) : l;
    }, l0);
  });

const value = (r: Result<Ledger | { ledger: Ledger }>, before: Ledger): Ledger =>
  !r.ok ? before : "rows" in r.value ? (r.value as Ledger) : r.value.ledger;

const drop = (l: Ledger, id: string): Ledger => ({ ...l, rows: l.rows.map((r) => (r.id === id ? { ...r, removed: true } : r)) });

function apply(l: Ledger, o: Op): Ledger {
  const rowAmount = (id: string) => l.rows.find((r) => r.id === id)?.amount ?? 0;
  switch (o.k) {
    case "even":
      return value(splitEven(l, o.row, o.people), l);
    case "custom": {
      const parts = o.people.map((p, i) => ({ person: p, w: o.weights[i] ?? 0 }));
      const total = rowAmount(o.row);
      const weightSum = sum(parts.map((p) => p.w)) || 1;
      const shares = parts.map((p) => ({ person: p.person, amount: Math.trunc((total * p.w) / weightSum) }));
      const [first] = shares;
      if (first) first.amount += total - sum(shares.map((s) => s.amount));
      return value(splitCustom(l, o.row, shares), l);
    }
    case "add":
      return value(addPerson(l, o.row, o.person), l);
    case "remove":
      return value(removePerson(l, o.row, o.person), l);
    case "link":
      return value(linkToShares(l, o.pay, o.picks), l);
    case "linkPerson":
      return value(linkToPerson(l, o.pay, o.person, UTC, o.amount), l);
    case "cash":
      return value(paidInCash(l, o.share, o.amount), l);
    case "onMe":
      return value(onMe(l, o.share, o.amount), l);
    case "unlink":
      return unlink(l, o.pay, o.share);
    case "unsettle":
      return unsettle(l, o.kind, o.share);
    case "refund":
      return value(applyRefund(l, o.refund, o.of), l);
    case "post": {
      // Sometimes posting again, which must change nothing.
      const posted = o.pending === "pending" ? "posted" : "postedPay";
      // The sync marks the replaced pending row removed: before its labels move (as the sync does), or after.
      // The bank never sends a posted row it dropped: nothing moves onto one.
      if (findRow(l, posted)?.removed) return l;
      const dropped = o.dropFirst ? drop(l, o.pending) : l;
      const result = carryOver(dropped, o.pending, posted);
      // Left on a dropped charge, a refund is its own open question (refund-of-gone-charge): not this test's.
      if (!result.ok) return refundsOf(l, o.pending).length > 0 ? l : dropped;
      return drop(result.value.ledger, o.pending);
    }
    case "drop":
      // A charge with a refund isn't dropped here: that's its own open question (check() names it, refund-of-gone-charge).
      return refundsOf(l, o.row).length > 0 ? l : drop(l, o.row);
    case "rest":
      return value(setRestIsIncome(l, o.pay, o.on), l);
    case "notPayback":
      return value(notPayback(l, o.pay), l);
  }
}

/**
 * What check() finds, less what the bank's drops leave (the sync's doing, never a change's): a settlement through
 * a row the bank dropped. Those count nowhere; everything else must be sound.
 */
function soundBesidesDropped(l: Ledger) {
  const dropped = (id: string) => findRow(l, id)?.removed === true;
  return check(l).filter(
    (p) =>
      !(p.code === "settlement-on-dropped-row" || (p.code === "link-from-gone-payment" && dropped(p.paymentRowId))),
  );
}

function invariants(l: Ledger): void {
  // 1 and 2: shares always add up to their row; links never exceed a payment (and no share is over-settled).
  expect(soundBesidesDropped(l)).toEqual([]);
  // 3: your spend + paid for others = total paid, for all time and for a slice of it.
  for (const range of [{ tz: UTC }, { from: "2026-12-10", to: "2026-12-20", tz: UTC }]) {
    const t = totals(l, range);
    expect(t.yourSpend + t.paidForOthers).toBe(t.totalPaid);
  }
  // 4: owed to you = paid for others − paid back (linked or cash), all time, with starting balances.
  const all = totals(l, { tz: UTC });
  const paidBack = sum(l.settlements.filter((s) => s.kind !== "onMe" && settlementCounts(s, (id) => findRow(l, id))).map((s) => s.amount));
  const starting = sum(l.startingBalances.map((b) => b.amount));
  expect(owedToYou(l).total).toBe(all.paidForOthers + starting - paidBack);
}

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
