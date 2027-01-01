/** The random ledgers the property tests share: made-up rows, and random splits, links, refunds and drops on them. */
import * as fc from "fast-check";
import { expect } from "vitest";
import {
  addPerson,
  applyRefund,
  carryOver,
  check,
  findRow,
  settlementCounts,
  refundsOf,
  linkToPerson,
  linkToShares,
  ME,
  notPayback,
  onMe,
  owedToYou,
  paidInCash,
  removePerson,
  setRestIsIncome,
  splitCustom,
  splitEven,
  sum,
  totals,
  unlink,
  unsettle,
  UTC,
  type Ledger,
  type Result,
  type ShareRef,
} from "../src";
import { ledgerOf, row } from "./helpers";

export const PEOPLE = [ME, "alex", "sam", "jordan"];
export const CHARGES = ["c0", "c1", "c2", "pending"];
export const PAYMENTS = ["p0", "p1", "p2", "pendingPay"];
export const ALL_ROWS = [...CHARGES, "posted", ...PAYMENTS, "postedPay"];

export const cents = (max: number) => fc.integer({ min: 1, max });
export const day = fc.integer({ min: 1, max: 28 }).map((d) => `2026-12-${String(d).padStart(2, "0")}`);
export const pick = <T>(xs: readonly T[]) => fc.constantFrom(...xs);
export const people = fc.subarray(PEOPLE, { minLength: 1 });
export const ref: fc.Arbitrary<ShareRef> = fc.oneof(
  fc.record({ rowId: pick([...CHARGES, "posted"]), person: pick(PEOPLE) }),
  fc.constant({ startingBalanceId: "start" }),
);

// Half the time leave the amount out, so the ledger fills it in.
export const maybeAmount = fc.oneof(fc.constant(undefined), fc.nat(30000));

export const op = fc.oneof(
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
export type Op = typeof op extends fc.Arbitrary<infer T> ? T : never;

export const start = fc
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

export const value = (r: Result<Ledger | { ledger: Ledger }>, before: Ledger): Ledger =>
  !r.ok ? before : "rows" in r.value ? (r.value as Ledger) : r.value.ledger;

export const drop = (l: Ledger, id: string): Ledger => ({ ...l, rows: l.rows.map((r) => (r.id === id ? { ...r, removed: true } : r)) });

export function apply(l: Ledger, o: Op): Ledger {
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
export function soundBesidesDropped(l: Ledger) {
  const dropped = (id: string) => findRow(l, id)?.removed === true;
  return check(l).filter(
    (p) =>
      !(p.code === "settlement-on-dropped-row" || (p.code === "link-from-gone-payment" && dropped(p.paymentRowId))),
  );
}

export function invariants(l: Ledger): void {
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

