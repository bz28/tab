import { schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { canUndo, undoHeldBack } from "@/lib/labels/apply";
import { rowSheet } from "@/lib/labels/sheets";

import { december } from "./test-helpers";
import { history } from "./write-path";

/**
 * G21: Undo never leaves a payback, cash or on me on a share it takes away. Putting a split back lets go of what the
 * share no longer holds, flagged to relink (as Just me does); anything else that would (a starting balance it takes
 * away) is refused by check()'s guard in words, nothing written, and History says why. Made-up December.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("undo after the share was settled", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => (testDb = await createTestDatabase(serverUrl ?? "")));
  afterAll(async () => testDb?.drop());

  /** What Undo on `entryId` does, with the state before and after it (which must be the same when it's refused). */
  async function tryUndo(d: Awaited<ReturnType<typeof december>>, entryId: string) {
    const before = await d.state();
    const result = await d.undo(entryId);
    const after = await d.state();
    const entry = (await history(testDb.db, d.userId)).find((e) => e.id === entryId);
    return { result, unchanged: JSON.stringify(after.ledger) === JSON.stringify(before.ledger), entry, after };
  }

  test("G21 undo a split whose share has since been paid back: the split goes, the payback comes loose, flagged to relink", async () => {
    const d = await december(testDb.db);
    // Whole Foods $86.40, split with Jordan: Jordan owes $43.20, and Jordan's $43.20 Zelle pays it back.
    const split = await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    const zelle = await d.arrive({ amount: 4320, name: "Zelle from Jordan Lee", bankCategory: "TRANSFER_IN", date: "2026-12-20", account: "checking" });
    await d.ok({ kind: "link", paymentRowId: zelle, picks: [{ share: d.share("whole-foods", "jordan") }] });
    const undone = await d.undo(split.id);
    expect(undone.ok).toBe(true);
    const tab = await d.view();
    expect(check(tab.state.ledger)).toEqual([]);
    expect(tab.rows.find((r) => r.row.id === zelle)?.left).toBe(4320);
    expect(tab.owedToYou.byPerson[d.person("jordan")]).toBe(0);
    const flags = rowSheet(tab.state, zelle)!.loose;
    expect(flags.map((l) => [l.words, l.relink])).toEqual([["Jordan Lee's $43.20 payback is no longer linked: the share it paid (Whole Foods) changed", `/activity/${zelle}/link`]]);
    // Undo of that Undo puts the split and the link back, exactly.
    if (!undone.ok || !undone.entry) throw new Error("no entry");
    expect((await d.undo(undone.entry.id)).ok).toBe(true);
    expect((await d.view()).rows.find((r) => r.row.id === zelle)?.left).toBe(0);
  });

  for (const kind of ["paidInCash", "onMe"] as const) {
    test(`G21 undo a split whose share has since been marked ${kind === "onMe" ? "on me" : "paid in cash"}: it comes off, flagged on the purchase`, async () => {
      const d = await december(testDb.db);
      const split = await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
      await d.ok({ kind, share: d.share("whole-foods", "jordan") });
      expect((await d.undo(split.id)).ok).toBe(true);
      const tab = await d.view();
      expect(check(tab.state.ledger)).toEqual([]);
      const how = kind === "paidInCash" ? "paid in cash" : "on you";
      expect(rowSheet(tab.state, d.row("whole-foods"))!.loose.map((l) => l.words)).toEqual([`Jordan Lee's $43.20 ${how} came off: their share of Whole Foods changed`]);
    });
  }

  test("G21 undo 'a new person who owes $40.00' after a payment was linked to that starting balance: refused in words (check()'s guard), and History says why", async () => {
    const d = await december(testDb.db);
    const made = await d.ok({ kind: "createPerson", name: "Morgan Reyes", owes: { amount: 4000, date: "2026-11-01" } });
    const state = await d.state();
    const morgan = state.ledger.people.find((p) => p.name === "Morgan Reyes")!.id;
    const balance = state.ledger.startingBalances.find((b) => b.person === morgan)!;
    const zelle = await d.arrive({ amount: 4000, name: "Zelle from Morgan Reyes", bankCategory: "TRANSFER_IN", date: "2026-12-20", account: "checking" });
    await d.ok({ kind: "link", paymentRowId: zelle, picks: [{ share: { startingBalanceId: balance.id } }] });
    const { result, unchanged, entry, after } = await tryUndo(d, made.id);
    expect(result).toEqual({ ok: false, error: "$40.00 of what Morgan Reyes owed before Tab is paid back: unlink it first" });
    expect(unchanged).toBe(true);
    expect(canUndo(after, { patches: entry!.patches })).toBe(false);
    expect(undoHeldBack(after, { patches: entry!.patches })).toBe("$40.00 of what Morgan Reyes owed before Tab is paid back: unlink it first");
    // Morgan and the balance are still there in the database too.
    const stored = await withUser(testDb.db, d.userId, async (tx) => (await tx.select().from(s.startingBalances)).map((b) => b.id));
    expect(stored).toContain(balance.id);
  });
});
