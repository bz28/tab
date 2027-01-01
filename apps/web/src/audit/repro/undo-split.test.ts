/** AUDIT REPRO: undoing a split after its share was linked. */
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME } from "@tab/ledger";
import { schema as s, withUser } from "@tab/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { december } from "@/lib/server/labels/test-helpers";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
describe.skipIf(!serverUrl)("audit repro", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => (testDb = await createTestDatabase(serverUrl ?? "")));
  afterAll(async () => testDb?.drop());

  test("R1 undo a split whose share has since been paid back", async () => {
    const d = await december(testDb.db);
    // Whole Foods $86.40, just you. Split it with Jordan: Jordan owes $43.20.
    const split = await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    // Jordan's Venmo ($25 gift row in the made-up December) is linked to that share... use a new $43.20 Zelle.
    const zelle = await d.arrive({ amount: 4320, name: "Zelle from Jordan Lee", bankCategory: "TRANSFER_IN", date: "2026-12-20", account: "checking" });
    await d.ok({ kind: "link", paymentRowId: zelle, picks: [{ share: d.share("whole-foods", "jordan") }] });
    // Now undo the split (History → Undo on "Split").
    let result: unknown;
    try {
      result = await d.undo(split.id);
    } catch (e) {
      result = { threw: String(e).slice(0, 200), cause: String((e as { cause?: unknown }).cause).slice(0, 200) };
    }
    const tab = await d.view();
    console.log("undo result", JSON.stringify(result));
    console.log("check after", JSON.stringify(check(tab.state.ledger)));
    console.log("zelle left", tab.rows.find((r) => r.row.id === zelle)?.left, "jordan owes", tab.owedToYou.byPerson[d.person("jordan")]);
    expect(result).toMatchObject({ ok: false });
  });

  for (const kind of ["paidInCash", "onMe"] as const) {
    test(`R1b undo a split whose share has since been marked ${kind}`, async () => {
      const d = await december(testDb.db);
      const split = await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
      await d.ok({ kind, share: d.share("whole-foods", "jordan") });
      let result: unknown;
      try {
        result = await d.undo(split.id);
      } catch (e) {
        result = { threw: String((e as { cause?: unknown }).cause).slice(0, 160) };
      }
      console.log(kind, "undo result", JSON.stringify(result));
      expect(result).toMatchObject({ ok: false });
    });
  }

  test("R1c undo 'createPerson with a starting balance' after a payment was linked to it", async () => {
    const d = await december(testDb.db);
    const made = await d.ok({ kind: "createPerson", name: "Morgan", owes: { amount: 4000, date: "2026-11-01" } });
    const tab = await d.view();
    const bal = tab.state.ledger.startingBalances.find((b) => tab.state.ledger.people.find((p) => p.id === b.person)?.name === "Morgan")!;
    console.log("MADE", JSON.stringify(made.patches), "STATE bal", JSON.stringify(bal), "people", JSON.stringify(tab.state.ledger.people));
    const zelle = await d.arrive({ amount: 4000, name: "Zelle from Morgan", bankCategory: "TRANSFER_IN", date: "2026-12-20", account: "checking" });
    await d.ok({ kind: "link", paymentRowId: zelle, picks: [{ share: { startingBalanceId: bal.id } }] });
    let result: unknown;
    try {
      result = await d.undo(made.id);
    } catch (e) {
      result = { threw: String((e as { cause?: unknown }).cause).slice(0, 160) };
    }
    console.log("createPerson undo result", JSON.stringify(result).slice(0, 80));
    const after = await d.view();
    const dbRows = await withUser(testDb.db, d.userId, async (tx) => ({ people: (await tx.select().from(s.people)).map((p) => p.name), balances: await tx.select().from(s.startingBalances) }));
    console.log("DB", JSON.stringify(dbRows));
    const z = after.rows.find((r) => r.row.id === zelle)!;
    console.log("AFTER: zelle type", z.labels.type, "left", z.left, "settlements from it", JSON.stringify(after.state.ledger.settlements.filter((s) => s.kind === "link" && s.paymentRowId === zelle)), "people", after.state.ledger.people.map((p) => p.name).join(","), "balances", after.state.ledger.startingBalances.length, "check", JSON.stringify(check(after.state.ledger)));
    expect(result).toMatchObject({ ok: false });
  });
});
