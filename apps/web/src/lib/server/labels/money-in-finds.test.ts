import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { openOn } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { moneyInFor } from "@/lib/labels/sheets";
import { draftLine } from "@/lib/tab/review";
import { knownAs } from "@/lib/tab/views";

import { december, whole, type December } from "./test-helpers";

/**
 * Money in finds the right purchase (X6, X7, X9, X10): what they owed before Tab said on the card, a payment left
 * unlinked, a person's own payments first on their page, and the names you told Tab shown beside a Venmo or Zelle.
 * Fake people and amounts only.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("money in finds the right purchase", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const venmoFrom = (name: string, amount: number, date: string) => d.arrive({ amount, name: `${name} "coffee"`, bankCategory: null, date, account: "venmo" });

  test("X7 what Sean owed before Tab, said on the card: someone new, a starting balance of that much on your start date, paid by the payment; one entry, and Undo takes both back", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sean Diaz", 4700, "2026-12-28");
    const entry = await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { name: "Sean Diaz" }, picks: [{ beforeTab: true, amount: 4700 }] });
    const state = await d.state();
    const sean = state.ledger.people.find((p) => p.name === "Sean Diaz");
    expect(sean).toBeDefined();
    const balances = state.ledger.startingBalances.filter((b) => b.person === sean?.id);
    expect(balances).toEqual([{ id: expect.any(String), person: sean?.id, amount: 4700, date: state.startDate }]);
    // The payment paid it: nothing left open on it, and nothing left on the payment.
    const balance = balances[0];
    expect(balance && openOn(state.ledger, { startingBalanceId: balance.id })).toBe(0);
    expect(state.ledger.settlements.filter((s) => s.kind === "link" && s.paymentRowId === payment)).toEqual([
      expect.objectContaining({ share: { startingBalanceId: balance?.id }, amount: 4700 }),
    ]);
    expect(entry.after).toContain("what Sean Diaz owed before Tab $47.00");
    // One Undo: the link, the balance and Sean all go.
    expect((await d.undo(entry.id)).ok).toBe(true);
    const after = await d.state();
    expect(after.ledger.startingBalances.some((b) => b.person === sean?.id)).toBe(false);
    expect(after.ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === payment)).toBe(false);
  });

  test("X7 what they owed before Tab goes with a purchase in one payback, for someone of yours; it's one amount, asked once", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sam Park", 5000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 3000 }, { beforeTab: true, amount: 2000 }] });
    const state = await d.state();
    const added = state.ledger.startingBalances.filter((b) => b.person === d.person("sam") && b.amount === 2000);
    expect(added).toHaveLength(1);
    const again = await venmoFrom("Sam Park", 4000, "2026-12-21");
    const twice = await d.refused({ kind: "paidBackFor", paymentRowId: again, from: { person: d.person("sam") }, picks: [{ beforeTab: true, amount: 1000 }, { beforeTab: true, amount: 3000 }] });
    expect(twice).toBe("What they owed before Tab is one amount: pick it once");
    const zero = await d.refused({ kind: "paidBackFor", paymentRowId: again, from: { person: d.person("sam") }, picks: [{ beforeTab: true, amount: 0 }] });
    expect(zero).toMatch(/./);
  });

  test("X6 a payment left unlinked says so on the summary, all of it still to link", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sean Diaz", 4700, "2026-12-28");
    const tab = whole(await d.view());
    expect(draftLine(tab, payment, { answer: { kind: "review", rowId: payment } }, "2026")).toEqual({
      group: "Paybacks",
      what: "left unlinked · $47.00 left",
      words: expect.stringContaining("→ left unlinked · $47.00 left"),
    });
    // Money in the bank calls income, checked as it is, says Income, never a payback left unlinked.
    const pay = await d.arrive({ amount: 250000, name: "ACME PAYROLL", bankCategory: "INCOME", date: "2026-12-30", account: "checking" });
    const after = whole(await d.view());
    expect(after.rows.find((r) => r.row.id === pay)?.labels.type).toBe("Income");
    expect(draftLine(after, pay, { answer: { kind: "review", rowId: pay } }, "2026")).toMatchObject({ group: "Income, transfers and refunds", what: "Income" });
    // Money out checked as it is is still just you.
    expect(draftLine(tab, d.row("tickets"), { answer: { kind: "review", rowId: d.row("tickets") } }, "2026")?.group).toBe("Just you");
  });

  test("X9 Sam's payments are his own name or a name he goes by, or already linked to him; never a guess from part of a name", async () => {
    d = await december(testDb.db);
    const remembered = await venmoFrom("Sam P", 3000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: remembered, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 1000 }], leaveRest: true });
    const again = await venmoFrom("Sam P", 2500, "2026-12-22");
    const own = await venmoFrom("Sam Park", 2000, "2026-12-23");
    const lookalike = await venmoFrom("Samantha Parker", 1500, "2026-12-24");
    const list = moneyInFor(await d.state(), d.person("sam"));
    const theirs = list.filter((m) => m.theirs).map((m) => m.id);
    expect(theirs).toEqual(expect.arrayContaining([remembered, again, own]));
    expect(theirs).not.toContain(lookalike);
    // Theirs first, each part newest first; every other payment after, still there to pick.
    expect(list.slice(0, theirs.length).every((m) => m.theirs)).toBe(true);
    expect(list.map((m) => m.id)).toContain(lookalike);
    const dates = list.filter((m) => m.theirs).map((m) => m.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  test("X10 a name you told Tab shows who it is, either way the money went; their own name shows nothing more", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sam P", 3000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 3000 }] });
    const out = await d.arrive({ amount: -1800, name: "Sam P", bankCategory: null, date: "2026-12-21", account: "venmo" });
    const own = await venmoFrom("Sam Park", 2000, "2026-12-23");
    const state = await d.state();
    const rowOf = (id: string) => state.ledger.rows.find((r) => r.id === id);
    const payRow = rowOf(payment);
    const outRow = rowOf(out);
    const ownRow = rowOf(own);
    expect(payRow && knownAs(state, payRow)).toBe("Sam Park");
    expect(outRow && knownAs(state, outRow)).toBe("Sam Park");
    expect(ownRow && knownAs(state, ownRow)).toBeNull();
    // On the screens' own row views too.
    expect((await d.screen({ screen: "row", rowId: out })).rows.find((r) => r.row.id === out)?.row.party).toBe("Sam P");
  });
});
