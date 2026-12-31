import { describe, expect, test } from "vitest";
import {
  applyRefund,
  check,
  countsInSpend,
  findTransfers,
  linkToPerson,
  ME,
  onMe,
  owedToYou,
  personCard,
  retype,
  splitEven,
  totals,
  UTC,
  type Ledger,
  type Row,
} from "../src";
import { ledgerOf, must, row } from "./helpers";

/** A row you added: on no account, how you paid in your words. */
const added = (r: Pick<Row, "id" | "amount"> & Partial<Row>): Row => ({ ...row({ ...r }), accountId: null, added: { how: "Cash" }, bankCategoryId: null, ...r });

describe("Q. Rows you add (option A)", () => {
  // The worked example in docs/decisions/2026-12-31_rows_you_add.md.
  const atm = row({ id: "atm", amount: -20000, name: "ATM withdrawal", accountId: "checking", bankCategoryId: null });
  const dinner = added({ id: "dinner", amount: -6000, name: "Dinner at Lupa" });

  test("Q1 ATM $200 counts as spend; a $60 cash dinner split 3 ways: Alex and Sam owe $20 each, your spend unchanged", () => {
    const before = ledgerOf([atm]);
    const split = must(splitEven(ledgerOf([atm, dinner]), "dinner", [ME, "alex", "sam"])).ledger;
    expect(totals(before, { tz: UTC }).yourSpend).toBe(20000);
    const t = totals(split, { tz: UTC });
    expect(t).toMatchObject({ yourSpend: 20000, totalPaid: 20000, paidForOthers: 0 });
    expect(owedToYou(split)).toEqual({ total: 4000, byPerson: { alex: 2000, sam: 2000, jordan: 0 } });
    expect(personCard(split, "alex")).toMatchObject({ paidFor: 2000, owesYou: 2000 });
    expect(countsInSpend(dinner)).toBe(false);
    expect(countsInSpend(atm)).toBe(true);
  });

  test("Q1 Alex pays his $20 back on Venmo, linked to his share of the cash dinner: he owes nothing, your spend is still $200", () => {
    const venmo = row({ id: "venmo-alex", amount: 2000, name: "Alex Chen" });
    const split = must(splitEven(ledgerOf([atm, dinner, venmo]), "dinner", [ME, "alex", "sam"])).ledger;
    const linked = must(linkToPerson(split, "venmo-alex", "alex", UTC)).ledger;
    expect(owedToYou(linked).byPerson).toMatchObject({ alex: 0, sam: 2000 });
    expect(totals(linked, { tz: UTC })).toMatchObject({ yourSpend: 20000, totalPaid: 20000, income: 0 });
    expect(check(linked)).toEqual([]);
  });

  test("Q1 On me on a share of a row you added: they owe nothing, and your spend still doesn't move (the ATM counted it)", () => {
    const split = must(splitEven(ledgerOf([atm, dinner]), "dinner", [ME, "alex", "sam"])).ledger;
    const mine = must(onMe(split, { rowId: "dinner", person: "sam" }));
    expect(owedToYou(mine).byPerson.sam).toBe(0);
    expect(totals(mine, { tz: UTC })).toMatchObject({ yourSpend: 20000, totalPaid: 20000, paidForOthers: 0 });
  });

  test("Q4 money in you added pays shares back like any money in; as Income it counts as income", () => {
    const tacos = row({ id: "tacos", amount: -8000 });
    const cash = added({ id: "cash-in", amount: 4000, name: "Alex, cash" });
    const split = must(splitEven(ledgerOf([tacos, cash]), "tacos", [ME, "alex"])).ledger;
    const linked = must(linkToPerson(split, "cash-in", "alex", UTC)).ledger;
    expect(owedToYou(linked).byPerson.alex).toBe(0);
    expect(totals(linked, { tz: UTC })).toMatchObject({ yourSpend: 4000, totalPaid: 8000, paidForOthers: 4000, income: 0 });
    const gift: Ledger = { ...ledgerOf([added({ id: "gift", amount: 5000, name: "Birthday cash" })]) };
    const income = { ...gift, labels: { gift: { type: "Income" as const, categoryId: null, mode: "even" as const, shares: [{ person: ME, amount: 5000 }] } } };
    expect(totals(income, { tz: UTC }).income).toBe(5000);
  });

  test("Q3 a row you added is never a Transfer or a Refund, never refunded, and never paired as the same money", () => {
    const l = ledgerOf([dinner, added({ id: "in", amount: 6000 })]);
    const asTransfer = { ...l, labels: { dinner: retype({ type: "Spending", categoryId: null, mode: "even", shares: [{ person: ME, amount: -6000 }] }, "Transfer") } };
    expect(check(asTransfer)).toEqual([{ code: "added-row-type", rowId: "dinner" }]);
    // A bank refund of the cash dinner.
    const refund = row({ id: "refund", amount: 1000, name: "Lupa refund" });
    const refunded = must(applyRefund(ledgerOf([dinner, refund]), "refund", "dinner")).ledger;
    expect(check(refunded)).toEqual([{ code: "refund-of-added-row", rowId: "refund" }]);
    // The same amount on Venmo, a day apart, that names Venmo: still never the same money as a row on no account.
    const venmo = { ...row({ id: "v", amount: -6000, name: "Venmo", accountId: "venmo", namedAccount: "Chase Checking ··0193" }) };
    const bank = row({ id: "b", amount: -6000, name: "VENMO PAYMENT", accountId: "checking" });
    const input = (rows: Row[]) => ({ rows, accounts: [{ id: "venmo", name: "Venmo", mask: null, kind: "venmo" as const }, { id: "checking", name: "Chase", mask: "0193", kind: "checking" as const }], labels: {}, settlements: [], pairs: {}, apart: {} });
    expect(findTransfers(input([venmo, bank])).pairs).toHaveLength(1);
    const addedVenmo = added({ id: "a", amount: -6000, name: "Venmo" });
    expect(findTransfers(input([addedVenmo, bank])).pairs).toHaveLength(0);
    expect(findTransfers(input([addedVenmo, bank])).ties).toEqual({});
  });
});
