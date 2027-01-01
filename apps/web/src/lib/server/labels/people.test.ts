import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME, openOn, personCard, suggestPayback, NEW_YORK, totals } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { purchasesFor } from "@/lib/labels/lists";

import { december, type December } from "./test-helpers";

/**
 * People you add yourself, money in from someone who owes nothing, and paid back another way: each one
 * change through the write path against a real Postgres, read back, and undone as one step.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("people and money in", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => (d = await december(testDb.db));
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const personNamed = async (name: string) => (await d.state()).ledger.people.find((p) => p.name === name);

  test("N1 a Venmo row is read as who it's with and its note; a bank row with quotes keeps its name; the sender match uses the person, Zelle too", async () => {
    await fresh();
    const venmo = await d.arrive({ amount: 3000, name: 'Sam Park "pizza night 🍕"', bankCategory: null, date: "2026-12-29", account: "venmo" });
    const bank = await d.arrive({ amount: -1200, name: 'JOE "THE ART OF" COFFEE', bankCategory: null, date: "2026-12-29" });
    const view = await d.view();
    const v = view.rows.find((r) => r.row.id === venmo)?.row;
    expect(v?.name).toBe("Sam Park");
    expect(v?.venmoNote).toBe("pizza night 🍕");
    expect(view.rows.find((r) => r.row.id === bank)?.row).toMatchObject({ name: 'JOE "THE ART OF" COFFEE' });
    expect(view.rows.find((r) => r.row.id === bank)?.row.venmoNote).toBeUndefined();
    expect(suggestPayback(view.state.ledger, venmo, NEW_YORK)?.person).toBe(d.person("sam"));
    // A bank's "Zelle from Alex Chen" is matched to Alex, by the same reader.
    expect(suggestPayback(view.state.ledger, d.row("zelle-alex-110"), NEW_YORK)?.person).toBe(d.person("alex"));
  });

  test("N2 N4 money in from someone new: one change makes them, gives them a share of the purchase and links it; Undo takes all of it back", async () => {
    await fresh();
    const island = await d.arrive({ amount: -17365, name: "Island Grind", bankCategory: "FOOD_AND_DRINK", date: "2026-12-20" });
    const sean = await d.arrive({ amount: 4700, name: 'Sean Diaz "coffee"', bankCategory: null, date: "2026-12-27", account: "venmo" });
    const before = await d.state();
    const entry = await d.ok({ kind: "paidBackFor", paymentRowId: sean, from: { name: "Sean Diaz" }, picks: [{ rowId: island, amount: 4700 }] });
    const after = await d.view();
    const made = after.state.ledger.people.find((p) => p.name === "Sean Diaz");
    expect(made).toBeDefined();
    const shares = after.rows.find((r) => r.row.id === island)?.labels.shares;
    expect(shares).toEqual([
      { person: ME, amount: -12665 },
      { person: made?.id, amount: -4700, madeBy: sean },
    ]);
    expect(personCard(after.state.ledger, made?.id ?? "").owesYou).toBe(0);
    expect(after.rows.find((r) => r.row.id === sean)?.left).toBe(0);
    expect(after.toReview).not.toContain(sean);
    const undone = await d.undo(entry.id);
    expect(undone.ok).toBe(true);
    const back = await d.state();
    expect(back.ledger.people).toEqual(before.ledger.people);
    expect(back.ledger.settlements).toEqual(before.ledger.settlements);
    expect(back.ledger.labels[island]).toBeUndefined();
  });

  test("N3 N4 picks must add up to the payment unless you leave the rest on it; a name two people share is asked, never guessed", async () => {
    await fresh();
    const pay = d.row("deposit");
    const picks = [{ rowId: d.row("whole-foods"), amount: 2000 }];
    expect(await d.refused({ kind: "paidBackFor", paymentRowId: pay, from: { person: d.person("jordan") }, picks })).toMatch(/adds up to \$20\.00 of \$500\.00/);
    await d.ok({ kind: "paidBackFor", paymentRowId: pay, from: { person: d.person("jordan") }, picks, leaveRest: true });
    expect((await d.view()).rows.find((r) => r.row.id === pay)?.left).toBe(48000);
    // Two people whose names read the same ("Riley Kim", "Riley  Kim"): Tab asks who, never guesses.
    await d.ok({ kind: "createPerson", name: "Riley Kim" });
    await d.ok({ kind: "createPerson", name: "Riley  Kim" });
    const tacos = [{ rowId: d.row("dinner-tacos"), amount: 2500 }];
    expect(await d.refused({ kind: "paidBackFor", paymentRowId: d.row("venmo-jordan-gift"), from: { name: "riley kim" }, picks: tacos })).toMatch(/Two people are named/);
  });

  test("N2 the purchase list: every purchase newest first, a Venmo you sent named as yours, the hidden side of a pair left out", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.pair();
    const state = await d.state();
    const list = purchasesFor(state);
    const ids = list.map((p) => p.id);
    expect(list.map((p) => p.date)).toEqual([...list.map((p) => p.date)].sort().reverse());
    expect(list.find((p) => p.id === d.row("venmo-to-jordan"))?.name).toBe("your $30.00 Venmo to Jordan Lee");
    // Venmo's own fee is a purchase, but not a Venmo to anyone.
    expect(list.find((p) => p.id === d.row("venmo-fee"))?.name).toBe("Instant transfer fee");
    // The bank row that paid the sushi Venmo is the same money as the Venmo: only the Venmo is listed.
    expect(state.pairs[d.row("chase-venmo-sushi")]).toBe(d.row("venmo-sam-sushi"));
    expect(ids).not.toContain(d.row("chase-venmo-sushi"));
    expect(ids).toContain(d.row("venmo-sam-sushi"));
    // Money in, refunds and dropped rows are never purchases; November is there.
    for (const id of ["venmo-alex-150", "carbone-refund", "bar-tab-a"]) expect(ids).not.toContain(d.row(id));
    expect(ids).toContain(d.row("nov-dinner"));
    // What each person owes on a purchase is on it, by person: the screen reads it for whoever sent it.
    expect(list.find((p) => p.id === d.row("dinner-tacos"))).toMatchObject({ owedBy: { [d.person("alex")]: 4000 }, yours: 4000, refunded: false });
  });

  test("N5 + Add person, with what they already owe you: one change, a starting balance, undone as one", async () => {
    await fresh();
    const entry = await d.ok({ kind: "createPerson", name: "Riley Kim", owes: { amount: 4250, date: "2026-12-01" } });
    const riley = await personNamed("Riley Kim");
    const state = await d.state();
    expect(state.ledger.startingBalances.filter((b) => b.person === riley?.id)).toEqual([{ id: expect.any(String), person: riley?.id, amount: 4250, date: "2026-12-01" }]);
    expect((await d.view()).owedToYou.byPerson[riley?.id ?? ""]).toBe(4250);
    expect(await d.refused({ kind: "createPerson", name: "Pat", owes: { amount: 0, date: "2026-12-01" } })).toMatch(/more than \$0/);
    expect(await d.refused({ kind: "createPerson", name: "riley kim" })).toMatch(/already have/);
    expect((await d.undo(entry.id)).ok).toBe(true);
    const back = await d.state();
    expect(back.ledger.people.some((p) => p.name === "Riley Kim")).toBe(false);
    expect(back.ledger.startingBalances.some((b) => b.person === riley?.id)).toBe(false);
  });

  test("N6 rename a person", async () => {
    await fresh();
    await d.ok({ kind: "renamePerson", id: d.person("alex"), name: "Alex C." });
    expect((await d.state()).ledger.people.find((p) => p.id === d.person("alex"))?.name).toBe("Alex C.");
  });

  test("N7 paid back another way: oldest first, shown with its day, how and note; edited, then undone through history", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("jordan")] });
    const owed = (await d.view()).owedToYou.byPerson[d.person("jordan")] ?? 0;
    const entry = await d.ok({ kind: "paidAnotherWay", person: d.person("jordan"), amount: 5000, date: "2026-12-30", how: "Cash", note: "at the bar" });
    let state = await d.state();
    expect(state.cashPayments).toEqual([{ id: entry.entityId, person: d.person("jordan"), date: "2026-12-30", how: "Cash", note: "at the bar" }]);
    // Whole Foods (Dec 8) is older than the tacos (Dec 10): it's covered first.
    expect(await d.open(d.share("whole-foods", "jordan"))).toBe(0);
    expect(await d.open(d.share("dinner-tacos", "jordan"))).toBe(4000 - (5000 - 4320));
    expect((await d.view()).owedToYou.byPerson[d.person("jordan")]).toBe(owed - 5000);
    const edit = await d.ok({ kind: "paidAnotherWay", id: entry.entityId, person: d.person("jordan"), amount: 2000, date: "2026-12-29", how: "Apple Cash" });
    state = await d.state();
    expect(state.cashPayments).toEqual([{ id: entry.entityId, person: d.person("jordan"), date: "2026-12-29", how: "Apple Cash" }]);
    expect((await d.view()).owedToYou.byPerson[d.person("jordan")]).toBe(owed - 2000);
    expect(await d.refused({ kind: "paidAnotherWay", person: d.person("jordan"), amount: owed, date: "2026-12-29", how: "Cash" })).toMatch(/more than they owe/);
    expect((await d.undo(edit.id)).ok).toBe(true);
    expect((await d.view()).owedToYou.byPerson[d.person("jordan")]).toBe(owed - 5000);
    expect((await d.undo(entry.id)).ok).toBe(true);
    state = await d.state();
    expect(state.cashPayments).toEqual([]);
    expect((await d.view()).owedToYou.byPerson[d.person("jordan")]).toBe(owed);
  });

  test("N7 a payment whose last piece comes off goes with it; one you remove takes its pieces", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "paidAnotherWay", person: d.person("jordan"), amount: 1000, date: "2026-12-30", how: "Cash" });
    await d.ok({ kind: "justMe", rowId: d.row("whole-foods") });
    expect((await d.state()).cashPayments).toEqual([]);
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    const paid = await d.ok({ kind: "paidAnotherWay", person: d.person("jordan"), amount: 1000, date: "2026-12-30", how: "Cash" });
    await d.ok({ kind: "removeCashPayment", id: paid.entityId });
    const state = await d.state();
    expect(state.cashPayments).toEqual([]);
    expect(state.ledger.settlements.some((s) => s.kind === "cash")).toBe(false);
  });

  test("N7 Undo on a share's own cash mark leaves a payment another way's pieces on it alone", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "paidInCash", share: d.share("whole-foods", "jordan"), amount: 500 });
    const paid = await d.ok({ kind: "paidAnotherWay", person: d.person("jordan"), amount: 4000, date: "2026-12-30", how: "Apple Cash", shares: [d.share("whole-foods", "jordan"), d.share("dinner-tacos", "jordan")] });
    await d.ok({ kind: "unsettle", settlement: "cash", share: d.share("whole-foods", "jordan") });
    const state = await d.state();
    // Only the $5.00 mark came off; the Apple Cash payment keeps both its pieces ($40.00 in all).
    expect(state.cashPayments.map((c) => c.id)).toEqual([paid.entityId]);
    const pieces = state.ledger.settlements.filter((s) => s.kind === "cash");
    expect(pieces.every((s) => s.kind === "cash" && s.cashPaymentId === paid.entityId)).toBe(true);
    expect(pieces.reduce((sum, s) => sum + s.amount, 0)).toBe(4000);
    // Nothing of its own left on that share: there's nothing more to undo there.
    expect(await d.refused({ kind: "unsettle", settlement: "cash", share: d.share("whole-foods", "jordan") })).toMatch(/isn't marked paid in cash/);
    // The share's sheet shows the piece as that payment's: how, and which payment.
    const { shareSheet } = await import("@/lib/labels/sheets");
    expect(shareSheet(state, d.row("whole-foods"), d.person("jordan"))?.share.settled).toEqual([{ kind: "cash", amount: expect.any(Number), paidBy: { id: paid.entityId, how: "Apple Cash" } }]);
  });

  test("N7 more than the shares you ticked have open says so, not \"more than they owe\"", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("jordan")] });
    const why = await d.refused({ kind: "paidAnotherWay", person: d.person("jordan"), amount: 5000, date: "2026-12-30", how: "Cash", shares: [d.share("dinner-tacos", "jordan")] });
    expect(why).toBe("That's $10.00 more than the shares you ticked have open: tick more, or lower the amount");
  });

  test("N18 I covered it: one change moves exactly the covered cents into your spend, oldest shares first; the card's On me shows it; one Undo puts it all back", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("jordan")] });
    const jordan = d.person("jordan");
    const wholeFoods = await d.open(d.share("whole-foods", "jordan"));
    const tacos = await d.open(d.share("dinner-tacos", "jordan"));
    const before = await d.state();
    const spent = totals(before.ledger, { tz: NEW_YORK });
    const card = personCard(before.ledger, jordan);
    const { history } = await import("./write-path");
    const entries = (await history(testDb.db, d.userId)).length;
    // A part: all of Whole Foods (Dec 8, the older) and $5.00 of the tacos.
    const amount = wholeFoods + 500;
    const entry = await d.ok({ kind: "onMeFor", person: jordan, amount });
    const after = await d.state();
    const now = totals(after.ledger, { tz: NEW_YORK });
    expect(now.yourSpend - spent.yourSpend).toBe(amount);
    expect(spent.paidForOthers - now.paidForOthers).toBe(amount);
    expect(now.totalPaid).toBe(spent.totalPaid);
    expect(personCard(after.ledger, jordan)).toMatchObject({ onMe: card.onMe + amount, owesYou: card.owesYou - amount, paidBack: card.paidBack });
    expect(await d.open(d.share("whole-foods", "jordan"))).toBe(0);
    expect(await d.open(d.share("dinner-tacos", "jordan"))).toBe(tacos - 500);
    // The existing On me, one per share; one history entry, about Jordan.
    expect(after.ledger.settlements.filter((s) => s.kind === "onMe")).toEqual([
      { kind: "onMe", share: d.share("whole-foods", "jordan"), amount: wholeFoods },
      { kind: "onMe", share: d.share("dinner-tacos", "jordan"), amount: 500 },
    ]);
    expect(await history(testDb.db, d.userId)).toHaveLength(entries + 1);
    expect(entry).toMatchObject({ what: "On me", entityId: jordan });
    const { personSheet } = await import("@/lib/labels/sheets");
    expect(personSheet(after, jordan)?.card.onMe).toBe(card.onMe + amount);
    expect((await d.undo(entry.id)).ok).toBe(true);
    const undone = await d.state();
    expect(undone.ledger.settlements).toEqual(before.ledger.settlements);
    expect(totals(undone.ledger, { tz: NEW_YORK })).toEqual(spent);
    expect(personCard(undone.ledger, jordan)).toEqual(card);
  });

  test("N18 I covered it: only what the shares have open, never what they owed before Tab; the ticked shares in order", async () => {
    await fresh();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("jordan")] });
    const jordan = d.person("jordan");
    const tacos = await d.open(d.share("dinner-tacos", "jordan"));
    expect(await d.refused({ kind: "onMeFor", person: jordan, amount: tacos + 1, shares: [d.share("dinner-tacos", "jordan")] })).toBe(
      "That's $0.01 more than the shares you ticked have open: tick more, or lower the amount",
    );
    const balance = await d.ok({ kind: "setStartingBalance", person: jordan, amount: 1500, date: "2026-11-30" });
    expect(await d.refused({ kind: "onMeFor", person: jordan, amount: 100, shares: [{ startingBalanceId: balance.entityId }] })).toMatch(/can't be on you/);
    const open = (await d.state()).ledger;
    const all = (await d.open(d.share("whole-foods", "jordan"))) + tacos;
    expect(await d.refused({ kind: "onMeFor", person: jordan, amount: all + 1 })).toBe("That's $0.01 more than their shares have open");
    await d.ok({ kind: "onMeFor", person: jordan, amount: 500, shares: [d.share("dinner-tacos", "jordan")] });
    expect(await d.open(d.share("dinner-tacos", "jordan"))).toBe(tacos - 500);
    expect(openOn(open, { startingBalanceId: balance.entityId })).toBe(1500);
    expect(await d.open({ startingBalanceId: balance.entityId })).toBe(1500);
  });

  test("N8 remove someone only when nothing mentions them; Undo brings them back", async () => {
    await fresh();
    const why = await d.refused({ kind: "deletePerson", id: d.person("alex") });
    expect(why).toMatch(/keeps them/);
    // Tab's words: a split, a starting balance, a payment (never "rows").
    expect(why).not.toMatch(/\brows?\b/);
    await d.ok({ kind: "createPerson", name: "Riley Kim" });
    const riley = await personNamed("Riley Kim");
    const entry = await d.ok({ kind: "deletePerson", id: riley?.id ?? "" });
    expect(await personNamed("Riley Kim")).toBeUndefined();
    expect((await d.undo(entry.id)).ok).toBe(true);
    expect(await personNamed("Riley Kim")).toBeDefined();
  });
});
