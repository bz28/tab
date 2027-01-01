import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { NEW_YORK, personCard, totals, withMoneyLeft } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { owedPaid } from "@/components/money-in/paid-back-for";
import { purchasesFor } from "@/lib/labels/lists";
import { waitingFrom, waitingSum } from "@/lib/labels/sheets";
import { keepAsIncome } from "@/lib/labels/waiting-words";

import { december, type December } from "./test-helpers";

/**
 * Money in with some of it still unsorted ("$X left"): it stays in To review until it's all linked or the rest is kept
 * as income, a person's page adds up what they sent that isn't counted yet, and the Link sheet's "After Save, Alex owes
 * you" is what the ledger says after the save. Each through the write path against a real Postgres, undone as one step.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("money left on a payment", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => (d = await december(testDb.db));
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  /** A new $90.00 Venmo from Alex, and a purchase Alex wasn't on (yours alone) to pick. */
  const setUp = async () => {
    await fresh();
    const pay = await d.arrive({ amount: 9000, name: "Alex Chen", bankCategory: null, date: "2026-12-29", account: "venmo" });
    const lunch = await d.arrive({ amount: -12000, name: "Lilia", bankCategory: "FOOD_AND_DRINK", date: "2026-12-27" });
    return { pay, lunch };
  };
  const leftOf = async (rowId: string) => (await d.view()).rows.find((r) => r.row.id === rowId)?.left;

  test("AA1 a payment saved with money left stays in To review with its left; linking the rest takes it out; Undo brings it back", async () => {
    const { pay, lunch } = await setUp();
    const saved = await d.ok({ kind: "paidBackFor", paymentRowId: pay, from: { person: d.person("alex") }, picks: [{ rowId: lunch, amount: 8945 }], leaveRest: true });
    let view = await d.view();
    expect(view.rows.find((r) => r.row.id === pay)?.left).toBe(55);
    // Saved, and still asked: $0.55 of it isn't counted anywhere yet.
    expect(view.toReview).toContain(pay);
    expect(view.moneyLeft).toContainEqual({ rowId: pay, left: 55 });
    const rest = await d.ok({ kind: "paidBackFor", paymentRowId: pay, from: { person: d.person("alex") }, picks: [{ rowId: lunch, amount: 55 }] });
    view = await d.view();
    expect(view.rows.find((r) => r.row.id === pay)?.left).toBe(0);
    expect(view.toReview).not.toContain(pay);
    await d.undo(rest.id);
    view = await d.view();
    expect(view.toReview).toContain(pay);
    expect(await leftOf(pay)).toBe(55);
    await d.undo(saved.id);
    expect(await leftOf(pay)).toBe(9000);
  });

  test("AA2 Keep it as income: the left counts as income exactly once and leaves Not linked, the person's waiting money and To review; Undo restores both", async () => {
    const { pay, lunch } = await setUp();
    await d.ok({ kind: "paidBackFor", paymentRowId: pay, from: { person: d.person("alex") }, picks: [{ rowId: lunch, amount: 8945 }], leaveRest: true });
    const before = await d.view();
    const income = totals(before.state.ledger, { tz: NEW_YORK }).income;
    expect(waitingFrom(before.state, d.person("alex")).map((m) => m.id)).toContain(pay);
    const kept = await d.ok({ kind: "setRestIsIncome", paymentRowId: pay, restIsIncome: true });
    const after = await d.view();
    expect(totals(after.state.ledger, { tz: NEW_YORK }).income).toBe(income + 55);
    expect(withMoneyLeft(after.state.ledger).map((m) => m.rowId)).not.toContain(pay);
    expect(waitingFrom(after.state, d.person("alex")).map((m) => m.id)).not.toContain(pay);
    expect(after.toReview).not.toContain(pay);
    await d.undo(kept.id);
    const undone = await d.view();
    expect(totals(undone.state.ledger, { tz: NEW_YORK }).income).toBe(income);
    expect(undone.toReview).toContain(pay);
    expect(waitingFrom(undone.state, d.person("alex")).map((m) => m.id)).toContain(pay);
  });

  test("AA3 the footer's Count it as income is saved in the same change as the links: one history entry, one Undo", async () => {
    const { pay, lunch } = await setUp();
    const before = await d.view();
    const income = totals(before.state.ledger, { tz: NEW_YORK }).income;
    const entry = await d.ok({ kind: "paidBackFor", paymentRowId: pay, from: { person: d.person("alex") }, picks: [{ rowId: lunch, amount: 8945 }], leaveRest: true, restIsIncome: true });
    expect(entry.after).toContain("the $0.55 left is income");
    const after = await d.view();
    expect(totals(after.state.ledger, { tz: NEW_YORK }).income).toBe(income + 55);
    expect(after.toReview).not.toContain(pay);
    await d.undo(entry.id);
    const undone = await d.view();
    expect(totals(undone.state.ledger, { tz: NEW_YORK }).income).toBe(income);
    expect(undone.rows.find((r) => r.row.id === pay)?.left).toBe(9000);
  });

  test("AA4 the Link sheet's 'After Save, Alex owes you' is what personCard says after saving: a purchase Alex owes on takes off what's open on it, one Alex wasn't on takes off nothing", async () => {
    const { pay, lunch } = await setUp();
    const alex = d.person("alex");
    const dinner = await d.arrive({ amount: -6000, name: "Christopher's", bankCategory: "FOOD_AND_DRINK", date: "2026-12-27" });
    await d.ok({ kind: "splitEven", rowId: dinner, people: [d.person("me"), alex] });
    const state = await d.state();
    const now = personCard(state.ledger, alex).owesYou;
    // Alex's share of Christopher's, as the Link sheet lists it: $30.00 open.
    const owedOn = purchasesFor(state).find((p) => p.id === dinner);
    if (!owedOn) throw new Error("no purchase Alex owes on");
    const open = owedOn.owedBy[alex] ?? 0;
    const picks = [
      // More than is open on it: only the open part comes off; the rest grows Alex's share by as much as it pays.
      { amount: Math.min(open + 100, 8500), item: { owed: open } },
      { amount: 400, item: { owed: 0 } },
    ];
    const after = now - owedPaid(picks);
    expect(after).toBe(now - Math.min(open, picks[0]?.amount ?? 0));
    await d.ok({
      kind: "paidBackFor",
      paymentRowId: pay,
      from: { person: alex },
      picks: [
        { rowId: owedOn.id, amount: picks[0]?.amount ?? 0 },
        { rowId: lunch, amount: 400 },
      ],
      leaveRest: true,
    });
    expect(personCard((await d.state()).ledger, alex).owesYou).toBe(after);
  });

  test("AA5 a person's waiting money adds up across payments, and says when it's more than they owe", async () => {
    await fresh();
    const a = await d.arrive({ amount: 2000, name: "Alex Chen", bankCategory: null, date: "2026-12-29", account: "venmo" });
    const b = await d.arrive({ amount: 1500, name: "Alex Chen", bankCategory: null, date: "2026-12-30", account: "venmo" });
    const state = await d.state();
    const alex = d.person("alex");
    const waiting = waitingFrom(state, alex);
    expect(waiting.map((m) => m.id)).toEqual(expect.arrayContaining([a, b]));
    const sum = waitingSum(waiting, personCard(state.ledger, alex).owesYou);
    expect(sum.total).toBe(waiting.reduce((t, m) => t + m.left, 0));
    expect(sum.count).toBe(waiting.length);
    // Pure: more sent than owed is the difference, never below nothing.
    expect(waitingSum([{ left: 2000 }, { left: 1500 }], 2329)).toEqual({ total: 3500, count: 2, over: 1171, notTakenOff: 3500 });
    expect(waitingSum([{ left: 2000 }], 2371)).toEqual({ total: 2000, count: 1, over: 0, notTakenOff: 2000 });
    // Owing nothing (or you owe them): nothing for it to come off, so the line under what they owe says nothing.
    expect(waitingSum([{ left: 500 }], -300)).toEqual({ total: 500, count: 1, over: 500, notTakenOff: 0 });
    expect(waitingSum([{ left: 500 }], 0)).toEqual({ total: 500, count: 1, over: 500, notTakenOff: 0 });
  });

  test("AA9 Keep it as income is one answer everywhere: nothing linked, the payment becomes Income, filed as income (as Income or a gift); part linked, its links stay and the rest counts as income", async () => {
    const { pay, lunch } = await setUp();
    const whole = await d.ok(keepAsIncome({ id: pay, amount: 9000 }, 9000));
    let view = await d.view();
    let row = view.rows.find((r) => r.row.id === pay);
    expect(row?.labels.type).toBe("Income");
    expect(row?.labels.categoryId).toBeTruthy();
    expect(view.toReview).not.toContain(pay);
    await d.undo(whole.id);
    await d.ok({ kind: "paidBackFor", paymentRowId: pay, from: { person: d.person("alex") }, picks: [{ rowId: lunch, amount: 8945 }], leaveRest: true });
    await d.ok(keepAsIncome({ id: pay, amount: 9000 }, 55));
    view = await d.view();
    row = view.rows.find((r) => r.row.id === pay);
    expect(row?.labels).toMatchObject({ type: "Payback", restIsIncome: true });
    expect(view.moneyLeft.map((m) => m.rowId)).not.toContain(pay);
    expect(view.toReview).not.toContain(pay);
  });
});
