import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { effectiveLabels, findRow, ME, type RowType } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { typesFor } from "@/lib/labels/changes";
import { pairChoices, refundChoices } from "@/lib/labels/sheets";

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

  test("P7 Same money as: rows of the same amount within 10 days, not paired; picking one pairs them, hiding the side the rules would", async () => {
    await fresh();
    // The December's card payment, unpaired: each side lists the other.
    await d.ok({ kind: "unpair", hiddenRowId: d.row("card-payment-out") });
    const choices = pairChoices(await d.state(), d.row("card-payment-out"));
    expect(choices?.pairedWith).toBeNull();
    const other = choices?.choices.find((c) => c.row.id === d.row("card-payment-in"));
    expect(other).toEqual(expect.objectContaining({ hidden: d.row("card-payment-out"), counted: d.row("card-payment-in") }));
    for (const c of choices?.choices ?? []) expect(Math.abs(c.row.amount)).toBe(150000);
    await d.ok({ kind: "setType", rowId: d.row("card-payment-out"), type: "Transfer" });
    const entry = await d.ok({ kind: "pairTransfer", hiddenRowId: other?.hidden ?? "", countedRowId: other?.counted ?? "" });
    expect(entry.what).toBe("Same money");
    expect((await d.state()).pairs[d.row("card-payment-out")]).toBe(d.row("card-payment-in"));
    // Paired: nothing to pick, it says what it's paired with (from either side).
    expect(pairChoices(await d.state(), d.row("card-payment-in"))?.pairedWith?.id).toBe(d.row("card-payment-out"));
    expect(pairChoices(await d.state(), d.row("card-payment-in"))?.choices).toEqual([]);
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
