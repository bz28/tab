import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { effectiveLabels, findRow, ME, type RowType } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { typesFor } from "@tab/ledger";
import { pairBreaks } from "@/lib/labels/retype";
import { refundChoices } from "@/lib/labels/lists";
import { pairChoices } from "@/lib/labels/sheets";

import { december, type December } from "./test-helpers";
import { history, preview } from "./write-path";

/**
 * Editing a row (section P of docs/test_cases.md) against a real Postgres, on
 * the made-up December: refunds picked with their charge, pairing by hand and
 * unpairing, a paired row's type changed with its pair in one step, and the
 * words the history keeps.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("editing a row", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  // The made-up December with what these tests read, as the demo has it: tacos split with Alex, Carbone with Sam and refunded, transfers paired.
  const fresh = async () => {
    d = await december(testDb.db);
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("sam")] });
    await d.ok({ kind: "refund", rowId: d.row("carbone-refund"), of: d.row("carbone") });
    await d.pair();
  };

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const typeOf = async (id: string) => {
    const state = await d.state();
    const row = findRow(state.ledger, d.row(id));
    return row ? effectiveLabels(state.ledger, row).type : undefined;
  };

  test("P4 the types a row offers are exactly the ones the write path saves (Refund with its charge)", async () => {
    await fresh();
    const all: RowType[] = ["Spending", "Income", "Transfer", "Payback", "Refund"];
    for (const id of ["dinner-tacos", "venmo-alex-150"]) {
      const amount = findRow((await d.state()).ledger, d.row(id))?.amount ?? 0;
      for (const type of all) {
        const result = await preview(testDb.db, d.userId, { kind: "setType", rowId: d.row(id), type });
        const offered = typesFor({ amount }).includes(type);
        // Refund is offered on money in, and saved by picking its charge (the refund change), never on its own.
        if (type === "Refund") expect(result.ok ? true : result.error, `${id} ${type}`).toBe(offered ? "Pick the charge it refunds" : "Refund is money in");
        else expect(result.ok, `${id} ${type}`).toBe(offered);
      }
    }
  });

  test("P4 Refund of which charge: a plain list, newest first, of purchases from before it with room for it; picking one saves it", async () => {
    await fresh();
    const state = await d.state();
    const choices = refundChoices(state, d.row("carbone-refund"));
    expect(choices?.current).toBe(d.row("carbone"));
    const charges = choices?.charges ?? [];
    expect(charges.length).toBeGreaterThan(1);
    expect(charges.map((c) => c.date)).toEqual([...charges.map((c) => c.date)].sort().reverse());
    for (const c of charges) {
      expect(c.amount).toBeLessThanOrEqual(-4000);
      expect(c.type).toBe("Spending");
      expect(c.date <= "2026-12-09").toBe(true);
    }
    // Money out has no refund to pick.
    expect(refundChoices(state, d.row("dinner-tacos"))).toBeNull();
    // Picking another charge moves the refund there, as one change with Undo.
    const entry = await d.ok({ kind: "refund", rowId: d.row("carbone-refund"), of: d.row("dinner-tacos") });
    expect(entry.after).toBe("Refund of Los Tacos No. 1 −$80.00");
    expect(refundChoices(await d.state(), d.row("carbone-refund"))?.current).toBe(d.row("dinner-tacos"));
    await d.undo(entry.id);
    expect(refundChoices(await d.state(), d.row("carbone-refund"))?.current).toBe(d.row("carbone"));
  });

  test("P7 Same money as: rows of the same amount within 10 days, not paired; picking one pairs them, hiding the side money left", async () => {
    await fresh();
    // The December's card payment, unpaired: each side lists the other.
    await d.ok({ kind: "unpair", hiddenRowId: d.row("card-payment-out") });
    // Unpairing put it back to Spending (the bank's words); Same money as… starts from a transfer.
    expect(pairChoices(await d.state(), d.row("card-payment-out"))?.choices).toEqual([]);
    await d.ok({ kind: "setType", rowId: d.row("card-payment-out"), type: "Transfer" });
    const choices = pairChoices(await d.state(), d.row("card-payment-out"));
    expect(choices?.pairedWith).toBeNull();
    const other = choices?.choices.find((c) => c.row.id === d.row("card-payment-in"));
    expect(other).toEqual(expect.objectContaining({ hidden: d.row("card-payment-out"), counted: d.row("card-payment-in") }));
    for (const c of choices?.choices ?? []) expect(Math.abs(c.row.amount)).toBe(150000);
    const entry = await d.ok({ kind: "pairTransfer", hiddenRowId: other?.hidden ?? "", countedRowId: other?.counted ?? "" });
    expect(entry.what).toBe("Same money");
    expect((await d.state()).pairs[d.row("card-payment-out")]).toBe(d.row("card-payment-in"));
    // Paired: nothing to pick, it says what it's paired with (from either side).
    expect(pairChoices(await d.state(), d.row("card-payment-in"))?.pairedWith?.id).toBe(d.row("card-payment-out"));
    expect(pairChoices(await d.state(), d.row("card-payment-in"))?.choices).toEqual([]);
  });

  test("P7 pairing by hand from a transfer to a purchase going the same way hides the transfer: the money still counts once", async () => {
    await fresh();
    const transfer = await d.arrive({ amount: -20000, name: "Online transfer", bankCategory: null, date: "2026-12-05", account: "checking" });
    const hotel = await d.arrive({ amount: -20000, name: "Hotel Fake", bankCategory: null, date: "2026-12-08" });
    await d.ok({ kind: "setType", rowId: transfer, type: "Transfer" });
    const before = (await d.december()).totals;
    const choice = pairChoices(await d.state(), transfer)?.choices.find((c) => c.row.id === hotel);
    expect(choice).toEqual(expect.objectContaining({ hidden: transfer, counted: hotel }));
    await d.ok({ kind: "pairTransfer", hiddenRowId: choice?.hidden ?? "", countedRowId: choice?.counted ?? "" });
    const after = (await d.december()).totals;
    expect(after.totalPaid).toBe(before.totalPaid);
    expect(after.yourSpend).toBe(before.yourSpend);
    expect(before.totalPaid).toBeGreaterThanOrEqual(20000);
  });

  test("P7 pairing by hand starts from a transfer: from a purchase there's nothing to pick, and the write path refuses to hide it behind a transfer", async () => {
    await fresh();
    const transfer = await d.arrive({ amount: -20000, name: "Online transfer", bankCategory: null, date: "2026-12-05", account: "checking" });
    const hotel = await d.arrive({ amount: -20000, name: "Hotel Fake", bankCategory: null, date: "2026-12-08" });
    await d.ok({ kind: "setType", rowId: transfer, type: "Transfer" });
    const before = (await d.december()).totals;
    expect(pairChoices(await d.state(), hotel)?.choices).toEqual([]);
    expect(await d.refused({ kind: "pairTransfer", hiddenRowId: hotel, countedRowId: transfer })).toBe(
      "Online transfer is a transfer, so hiding Hotel Fake behind it would count the money nowhere: pair them from Online transfer",
    );
    expect((await d.december()).totals).toEqual(before);
    // Income counts too (in income): it can't hide behind a transfer either; a refund can hide behind income (both count).
    const inTransfer = await d.arrive({ amount: 30000, name: "Moved in", bankCategory: null, date: "2026-12-05", account: "checking" });
    const paycheck = await d.arrive({ amount: 30000, name: "Paycheck Fake", bankCategory: "INCOME", date: "2026-12-06", account: "checking" });
    await d.ok({ kind: "setType", rowId: inTransfer, type: "Transfer" });
    await d.ok({ kind: "setType", rowId: paycheck, type: "Income" });
    const withIncome = (await d.december()).totals;
    expect(await d.refused({ kind: "pairTransfer", hiddenRowId: paycheck, countedRowId: inTransfer })).toMatch(/would count the money nowhere/);
    expect((await d.december()).totals).toEqual(withIncome);
    // A refund behind income: both count, so it's allowed (the old rule refused it).
    const bigBuy = await d.arrive({ amount: -30000, name: "Big Buy Fake", bankCategory: null, date: "2026-12-01" });
    const credit = await d.arrive({ amount: 30000, name: "Store credit", bankCategory: null, date: "2026-12-06" });
    await d.ok({ kind: "refund", rowId: credit, of: bigBuy });
    await d.ok({ kind: "pairTransfer", hiddenRowId: credit, countedRowId: paycheck });
    expect((await d.december()).totals.income).toBe(withIncome.income);
  });

  test("P8 the counted side of the same payment seen twice (a Venmo and the bank row that funded it) changes type without unpairing", async () => {
    await fresh();
    const venmo = d.row("venmo-sam-sushi");
    expect((await d.state()).pairs[d.row("chase-venmo-sushi")]).toBe(venmo);
    await d.ok({ kind: "setType", rowId: venmo, type: "Transfer" });
    const entry = await d.ok({ kind: "setType", rowId: venmo, type: "Spending" });
    expect(entry.after).toBe("Spending");
    expect((await d.state()).pairs[d.row("chase-venmo-sushi")]).toBe(venmo);
    expect(pairBreaks(await d.state(), venmo, "Spending")).toBeNull();
    // The hidden bank row is what the pair needs a Transfer: that one asks.
    expect(pairBreaks(await d.state(), d.row("chase-venmo-sushi"), "Spending")).not.toBeNull();
  });

  test("P8 a refund on a paired row is refused by its pair, in the same words, until it's unpaired", async () => {
    await fresh();
    expect(pairBreaks(await d.state(), d.row("card-payment-in"), "Refund")).not.toBeNull();
    expect(await d.refused({ kind: "refund", rowId: d.row("card-payment-in"), of: d.row("tickets") })).toBe(
      "It's paired with Payment to Chase card ending 4821 as the same money: unpair it to make it a refund",
    );
  });

  test("P6 P8 a paired row's type: refused with why until you say unpair; then one change, one Undo, both count again", async () => {
    await fresh();
    expect((await d.state()).pairs[d.row("card-payment-out")]).toBe(d.row("card-payment-in"));
    const before = (await d.december()).totals;
    // From either side, changing its type says what it's paired with.
    expect(await d.refused({ kind: "setType", rowId: d.row("card-payment-out"), type: "Spending" })).toBe(
      "It's paired with Payment thank you as the same money: unpair it to make it Spending",
    );
    expect(await d.refused({ kind: "setType", rowId: d.row("card-payment-in"), type: "Income" })).toBe(
      "It's paired with Payment to Chase card ending 4821 as the same money: unpair it to make it Income",
    );
    // Unpair in the same step: one history entry that undoes both.
    const entry = await d.ok({ kind: "setType", rowId: d.row("card-payment-out"), type: "Spending", unpair: true });
    expect([entry.what, entry.before, entry.after]).toEqual(["Type", "Transfer", "Spending, unpaired from Payment thank you"]);
    expect((await d.state()).pairs).toEqual(expect.not.objectContaining({ [d.row("card-payment-out")]: expect.anything() }));
    expect(await typeOf("card-payment-out")).toBe("Spending");
    expect((await d.december()).totals.totalPaid).toBe(before.totalPaid + 150000);
    // Kept apart: the sync never pairs these two again on its own (D7).
    await d.pair();
    expect((await d.state()).pairs[d.row("card-payment-out")]).toBeUndefined();
    await d.undo(entry.id);
    expect((await d.state()).pairs[d.row("card-payment-out")]).toBe(d.row("card-payment-in"));
    expect(await typeOf("card-payment-out")).toBe("Transfer");
    expect((await d.december()).totals).toEqual(before);
    // Unpair on its own, from the Same money section: both count by type again.
    const unpaired = await d.ok({ kind: "unpair", hiddenRowId: d.row("card-payment-out") });
    expect(unpaired.what).toBe("Unpaired");
    expect((await d.state()).pairs).toEqual(expect.not.objectContaining({ [d.row("card-payment-out")]: expect.anything() }));
  });

  test("P10 P11 Paid in cash and On me save at once, and their history says whose and how much", async () => {
    await fresh();
    const alex = d.share("dinner-tacos", "alex");
    const onMe = await d.ok({ kind: "onMe", share: alex });
    expect([onMe.what, onMe.before, onMe.after]).toEqual(["On me", "Alex Chen's $40.00 on Los Tacos No. 1", "now your spend"]);
    expect(await d.open(alex)).toBe(0);
    await d.undo(onMe.id);
    const cash = await d.ok({ kind: "paidInCash", share: alex });
    expect([cash.what, cash.before, cash.after]).toEqual(["Paid in cash", "Alex Chen's $40.00 on Los Tacos No. 1", "paid back in cash"]);
    const entries = await history(testDb.db, d.userId, d.row("dinner-tacos"));
    expect(entries.at(-1)?.what).toBe("Paid in cash");
  });
});
