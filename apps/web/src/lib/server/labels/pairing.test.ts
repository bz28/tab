import { schema } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { december, type December } from "./test-helpers";
import { history } from "./write-path";

/**
 * Transfer pairing (rule 5) against a real Postgres, on the made-up
 * December: the sync's run (`runPairing`) pairs the same money through the
 * one write path, stores ties for you to pick, and never redoes what you
 * undid. Named by case ID (docs/test_cases.md).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("transfer pairing", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => (d = await december(testDb.db));

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  const viewOf = async (fixtureId: string) => (await d.view()).rows.find((r) => r.row.id === d.row(fixtureId));
  const typeOf = async (id: string) => (await viewOf(id))?.labels.type;
  const pairsOf = async () => (await d.state()).pairs;

  describe("the December's same money", () => {
    test("D1 D2 D3 the sync pairs each, as its own change by sync, and each counts once", async () => {
      await fresh();
      const before = (await d.december()).totals;
      const run = await d.pair();
      expect(run.refused).toEqual([]);
      expect(run.paired.map((e) => [e.who, e.what])).toEqual([
        ["sync", "Same money"],
        ["sync", "Same money"],
        ["sync", "Same money"],
      ]);
      expect(await pairsOf()).toEqual({
        [d.row("chase-venmo-sushi")]: d.row("venmo-sam-sushi"),
        [d.row("card-payment-out")]: d.row("card-payment-in"),
        [d.row("chase-venmo-transfer-in")]: d.row("venmo-transfer-out"),
      });
      // D1: the Venmo counts (yours to split), the Chase row that funded it is hidden.
      expect(await typeOf("venmo-sam-sushi")).toBe("Spending");
      expect(await typeOf("chase-venmo-sushi")).toBe("Transfer");
      // D2 and D3: money between my accounts, a Transfer on both sides.
      for (const id of ["venmo-transfer-out", "chase-venmo-transfer-in", "card-payment-out", "card-payment-in"]) expect(await typeOf(id), id).toBe("Transfer");
      const after = (await d.december()).totals;
      expect(before.totalPaid - after.totalPaid).toBe(3200 + 150000 + 20000); // the Chase sushi row, the card payment, the Venmo transfer out
      // The card's payment in and the Chase deposit are no longer money in waiting to be linked ("$X left").
      const left = async () => (await d.view()).moneyLeft.map((m) => m.rowId);
      for (const id of ["card-payment-in", "chase-venmo-transfer-in"]) expect(await left(), id).not.toContain(d.row(id));
      expect(after.income).toBe(before.income);
      expect(after.yourSpend).toBe(before.yourSpend - 3200 - 150000 - 20000);
    });

    test("D1 a pair Tab made is stored as made by its rule, not by you", async () => {
      await fresh();
      await d.pair();
      const stored = await testDb.db.select().from(schema.transferPairs).where(eq(schema.transferPairs.userId, d.userId));
      expect(stored.map((p) => p.pairedBy)).toEqual(["rule", "rule", "rule"]);
      await d.ok({ kind: "unpair", hiddenRowId: d.row("chase-venmo-sushi") });
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: d.row("venmo-sam-sushi") });
      const [mine] = await testDb.db.select().from(schema.transferPairs).where(eq(schema.transferPairs.hiddenTransactionId, d.row("chase-venmo-sushi")));
      expect(mine?.pairedBy).toBe("user");
    });

    test("G9 paired transfers skip To review; the Venmo you still label and the tie stay in it", async () => {
      await fresh();
      await d.pair();
      const toReview = new Set((await d.view()).toReview);
      for (const id of ["chase-venmo-sushi", "venmo-transfer-out", "chase-venmo-transfer-in", "card-payment-out", "card-payment-in"]) expect(toReview.has(d.row(id)), id).toBe(false);
      expect(toReview.has(d.row("venmo-sam-sushi"))).toBe(true);
      expect(toReview.has(d.row("chase-venmo-32"))).toBe(true);
    });

    test("the account a Venmo row names stays on the server", async () => {
      await fresh();
      const view = await d.view();
      expect(JSON.stringify(view)).not.toContain("Chase Checking ··0193");
      expect(view.state.ledger.rows.some((r) => "namedAccount" in r)).toBe(false);
    });

    test("running it twice changes nothing the second time", async () => {
      await fresh();
      await d.pair();
      const state = await d.state();
      const entries = await history(testDb.db, d.userId);
      expect(await d.pair()).toEqual({ paired: [], refused: [], ties: state.ties });
      expect(await d.state()).toEqual(state);
      expect(await history(testDb.db, d.userId)).toEqual(entries);
    });
  });

  describe("D4 ties go to you", () => {
    test("D4 two $32 Venmos the same weekend, one Chase row: not paired, stored as a tie with both", async () => {
      await fresh();
      const run = await d.pair();
      const tie = [d.row("venmo-jordan-32"), d.row("venmo-alex-32")];
      expect(run.ties).toEqual({ [d.row("chase-venmo-32")]: tie });
      expect((await d.view()).ties).toEqual(run.ties);
      expect((await viewOf("chase-venmo-32"))?.tie).toEqual(tie);
      expect((await viewOf("chase-venmo-32"))?.pairedWith).toBeNull();
      // The tie is written by sync, with its own history line.
      const entries = await history(testDb.db, d.userId, d.row("chase-venmo-32"));
      expect(entries.map((e) => [e.who, e.what, e.after])).toEqual([["sync", "Same money", "1 row needs you to pick its match"]]);
      // ✓ Looks right waits for the pick.
      expect(await d.refused({ kind: "review", rowId: d.row("chase-venmo-32") })).toBe("Pick its match first");
    });

    test("D4 picking one pairs it with the Chase row; the other counts on its own; undo brings the card back", async () => {
      await fresh();
      await d.pair();
      const before = (await d.december()).totals;
      const picked = await d.ok({ kind: "pickTie", rowId: d.row("chase-venmo-32"), pick: d.row("venmo-alex-32") });
      expect(picked).toMatchObject({ who: "user", what: "Same money", before: "2 possible matches", after: "paired with Alex Chen −$32.00" });
      expect((await pairsOf())[d.row("chase-venmo-32")]).toBe(d.row("venmo-alex-32"));
      expect(await typeOf("chase-venmo-32")).toBe("Transfer");
      expect(await typeOf("venmo-jordan-32")).toBe("Spending");
      const chase = await viewOf("chase-venmo-32");
      expect([chase?.tie, chase?.reviewed, chase?.toReview]).toEqual([null, true, false]);
      expect(before.totalPaid - (await d.december()).totals.totalPaid).toBe(3200);
      // Pairing it again finds nothing new: the pick holds.
      expect((await d.pair()).paired).toEqual([]);

      const undone = await d.undo(picked.id);
      expect(undone.ok).toBe(true);
      expect((await viewOf("chase-venmo-32"))?.tie).toEqual([d.row("venmo-jordan-32"), d.row("venmo-alex-32")]);
      expect((await pairsOf())[d.row("chase-venmo-32")]).toBeUndefined();
      expect((await d.december()).totals).toEqual(before);
    });

    test("D4 neither: the Chase row counts on its own and Tab doesn't ask again", async () => {
      await fresh();
      await d.pair();
      const before = (await d.december()).totals;
      const neither = await d.ok({ kind: "pickTie", rowId: d.row("chase-venmo-32"), pick: null });
      expect(neither.after).toBe("neither: counts on its own");
      expect((await viewOf("chase-venmo-32"))?.tie).toBeNull();
      expect((await d.pair())).toMatchObject({ paired: [], ties: {} });
      expect((await d.december()).totals).toEqual(before);
    });

    test("D4 a pick that isn't one of the matches, or on a row with no tie, is refused", async () => {
      await fresh();
      await d.pair();
      expect(await d.refused({ kind: "pickTie", rowId: d.row("chase-venmo-32"), pick: d.row("venmo-to-jordan") })).toBe("That isn't one of the matches");
      expect(await d.refused({ kind: "pickTie", rowId: d.row("whole-foods"), pick: null })).toBe("There's nothing to pick here");
    });

    test("D4 splitting the tied row yourself ends the tie at once: it's yours now, not a transfer", async () => {
      await fresh();
      await d.pair();
      await d.ok({ kind: "splitEven", rowId: d.row("chase-venmo-32"), people: [d.person("me"), d.person("sam")] });
      expect((await viewOf("chase-venmo-32"))?.tie).toBeNull();
      expect((await d.view()).ties).toEqual({});
      expect(await d.refused({ kind: "pickTie", rowId: d.row("chase-venmo-32"), pick: d.row("venmo-alex-32") })).toBe("There's nothing to pick here");
      // Undo the split, and the tie comes back with it.
      const [split] = (await history(testDb.db, d.userId, d.row("chase-venmo-32"))).slice(-1);
      expect((await d.undo(split?.id ?? "")).ok).toBe(true);
      expect((await viewOf("chase-venmo-32"))?.tie).toEqual([d.row("venmo-jordan-32"), d.row("venmo-alex-32")]);
    });

    test("D4 a tied row stays in To review until you pick, even after you give it a category", async () => {
      await fresh();
      await d.pair();
      await d.ok({ kind: "setCategory", rowId: d.row("chase-venmo-32"), categoryId: d.category("restaurants") });
      expect((await viewOf("chase-venmo-32"))?.toReview).toBe(true);
      await d.ok({ kind: "pickTie", rowId: d.row("chase-venmo-32"), pick: null });
      expect((await viewOf("chase-venmo-32"))?.toReview).toBe(false);
    });
  });

  describe("when rows arrive", () => {
    const venmo = (amount: number, date: string, namedAccount?: string) =>
      d.arrive({ account: "venmo", amount, name: "Sam Park", bankCategory: null, date, ...(namedAccount ? { namedAccount } : {}) });
    const chase = (amount: number, date: string, name = "VENMO PAYMENT") => d.arrive({ account: "checking", amount, name, bankCategory: "TRANSFER", date });

    test("D5 the bank row arriving a day after the Venmo row pairs when it arrives", async () => {
      await fresh();
      await d.pair();
      const v = await venmo(-4500, "2026-12-26", "Chase Checking ··0193");
      expect((await d.pair()).paired).toEqual([]);
      const c = await chase(-4500, "2026-12-27");
      const run = await d.pair();
      expect(run.paired.map((e) => e.rows.sort())).toEqual([[c, v].sort()]);
      expect((await d.state()).pairs[c]).toBe(v);
    });

    test("D6 same amount, 5 days apart: not paired", async () => {
      await fresh();
      await venmo(-4500, "2026-12-26", "Chase Checking ··0193");
      const c = await chase(-4500, "2026-12-31");
      await d.pair();
      expect((await d.state()).pairs[c]).toBeUndefined();
    });

    test("D8 a Venmo paid from your Venmo balance counts as spend, even beside a Chase row that looks like it", async () => {
      await fresh();
      await d.pair();
      const before = (await d.december()).totals;
      const v = await venmo(-2400, "2026-12-27", "Venmo balance");
      const c = await chase(-2400, "2026-12-27");
      await d.pair();
      const state = await d.state();
      expect([state.pairs[c], state.ties[c], state.ties[v]]).toEqual([undefined, undefined, undefined]);
      expect((await d.december()).totals.yourSpend - before.yourSpend).toBe(2400 * 2);
    });

    test("decision: with no account named, a bank row that says Venmo is the evidence", async () => {
      await fresh();
      const v = await venmo(-4100, "2026-12-27");
      const c = await chase(-4100, "2026-12-28");
      await d.pair();
      expect((await d.state()).pairs[c]).toBe(v);
    });

    test("decision: with an account named, it must match", async () => {
      await fresh();
      await venmo(-4100, "2026-12-27", "Chase Sapphire ··4821");
      const c = await chase(-4100, "2026-12-28");
      await d.pair();
      expect((await d.state()).pairs[c]).toBeUndefined();
    });

    test("decision: a bank row that doesn't say Venmo is never the evidence", async () => {
      await fresh();
      await venmo(-4100, "2026-12-27");
      const c = await chase(-4100, "2026-12-27", "Sushi Nakazawa");
      await d.pair();
      expect((await d.state()).pairs[c]).toBeUndefined();
    });

    test("D1 rows from before Tab are paired too", async () => {
      await fresh();
      const v = await d.arrive({ account: "venmo", amount: -2900, name: "Jordan Lee", bankCategory: null, date: "2026-11-20", namedAccount: "Chase Checking ··0193", beforeTab: true });
      const c = await d.arrive({ account: "checking", amount: -2900, name: "VENMO PAYMENT", bankCategory: "TRANSFER", date: "2026-11-21", beforeTab: true });
      await d.pair();
      expect((await d.state()).pairs[c]).toBe(v);
    });

    test("a bank row you split yourself is left as you said", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("chase-venmo-sushi"), people: [d.person("me"), d.person("sam")] });
      await d.pair();
      expect((await pairsOf())[d.row("chase-venmo-sushi")]).toBeUndefined();
      expect(await typeOf("chase-venmo-sushi")).toBe("Spending");
    });

    test("D5 a category, or a mapping of the bank's category, on the bank row doesn't stop it pairing when the Venmo arrives", async () => {
      await fresh();
      const c = await chase(-4100, "2026-12-27");
      const other = await chase(-5200, "2026-12-27");
      await d.ok({ kind: "setCategory", rowId: c, categoryId: d.category("restaurants") });
      await d.ok({ kind: "mapBankCategory", name: "TRANSFER", categoryId: d.category("transfer") });
      const v = await venmo(-4100, "2026-12-28");
      const w = await venmo(-5200, "2026-12-28");
      await d.pair();
      expect([(await d.state()).pairs[c], (await d.state()).pairs[other]]).toEqual([v, w]);
    });

    test("D2 a Chase deposit you linked to a share keeps its link: the Venmo transfer that arrives later isn't paired with it", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [d.person("me"), d.person("alex")] });
      const deposit = await d.arrive({ account: "checking", amount: 10000, name: "VENMO TRANSFER", bankCategory: "TRANSFER", date: "2026-12-27" });
      await d.ok({ kind: "link", paymentRowId: deposit, picks: [{ share: d.share("tickets", "alex") }] });
      await d.arrive({ account: "venmo", amount: -10000, name: "Standard transfer to Chase", bankCategory: "TRANSFER", date: "2026-12-26" });
      await d.pair();
      const state = await d.state();
      expect(state.pairs[deposit]).toBeUndefined();
      expect(state.ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === deposit)).toBe(true);
    });

    test("D2 linking a tied deposit ends its tie; unlinking it brings the tie back", async () => {
      await fresh();
      await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [d.person("me"), d.person("alex")] });
      const deposit = await d.arrive({ account: "checking", amount: 10000, name: "VENMO TRANSFER", bankCategory: "TRANSFER", date: "2026-12-27" });
      const a = await d.arrive({ account: "venmo", amount: -10000, name: "Standard transfer to Chase", bankCategory: "TRANSFER", date: "2026-12-26" });
      const b = await d.arrive({ account: "venmo", amount: -10000, name: "Instant transfer to Chase", bankCategory: "TRANSFER", date: "2026-12-27" });
      await d.pair();
      expect((await d.state()).ties[deposit]).toEqual([a, b]);
      await d.ok({ kind: "link", paymentRowId: deposit, picks: [{ share: d.share("tickets", "alex") }] });
      const ties = (await d.state()).ties;
      expect(ties[deposit]).toBeUndefined();
      expect(Object.values(ties).flat()).not.toContain(deposit);
      await d.ok({ kind: "unlink", paymentRowId: deposit, share: d.share("tickets", "alex") });
      expect((await d.state()).ties[deposit]).toEqual([a, b]);
    });

    test("D1 a friend paying you on Venmo is never paired with a bank Venmo debit", async () => {
      await fresh();
      const samPays = await venmo(4100, "2026-12-27");
      const c = await chase(-4100, "2026-12-27");
      await d.pair();
      const state = await d.state();
      expect([state.pairs[c], state.ties[c]]).toEqual([undefined, undefined]);
      expect((await d.view()).rows.find((r) => r.row.id === samPays)?.labels.type).toBe("Payback");
    });
  });

  describe("D7 unpairing sticks", () => {
    test("D7 unpair by hand: both count by type, history notes it, and the next run doesn't pair them again", async () => {
      await fresh();
      await d.pair();
      const before = (await d.december()).totals;
      const unpaired = await d.ok({ kind: "unpair", hiddenRowId: d.row("chase-venmo-sushi") });
      expect([unpaired.who, unpaired.what, unpaired.after]).toEqual(["user", "Unpaired", "both count by type"]);
      expect(await typeOf("chase-venmo-sushi")).toBe("Spending");
      expect((await d.december()).totals.totalPaid - before.totalPaid).toBe(3200);
      expect((await d.pair()).paired).toEqual([]);
      expect((await pairsOf())[d.row("chase-venmo-sushi")]).toBeUndefined();
      // You can still pair them yourself.
      await d.ok({ kind: "pairTransfer", hiddenRowId: d.row("chase-venmo-sushi"), countedRowId: d.row("venmo-sam-sushi") });
      expect((await pairsOf())[d.row("chase-venmo-sushi")]).toBe(d.row("venmo-sam-sushi"));
    });

    test("D7 undoing a pair Tab made is unpairing it: the next run leaves them apart; undoing that undo pairs them again", async () => {
      await fresh();
      const run = await d.pair();
      const sushi = run.paired.find((e) => e.rows.includes(d.row("chase-venmo-sushi")));
      if (!sushi) throw new Error("no sushi pair");
      const undone = await d.undo(sushi.id);
      if (!undone.ok || !undone.entry) throw new Error("undo refused");
      expect((await pairsOf())[d.row("chase-venmo-sushi")]).toBeUndefined();
      expect((await d.pair()).paired).toEqual([]);
      expect((await pairsOf())[d.row("chase-venmo-sushi")]).toBeUndefined();
      // Undo the undo: you put the pair back yourself.
      expect((await d.undo(undone.entry.id)).ok).toBe(true);
      expect((await pairsOf())[d.row("chase-venmo-sushi")]).toBe(d.row("venmo-sam-sushi"));
    });
  });
});
