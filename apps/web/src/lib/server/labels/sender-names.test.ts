import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME, NEW_YORK, senderMatch, suggestPayback } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { december, type December } from "./test-helpers";

/**
 * Names people go by as a payment's sender (S9–S14): saying who sent a payment from "Sam P" remembers that "Sam P"
 * is Sam Park, through the write path, with history and Undo; the next payment from "Sam P" is his by itself.
 * Fake people and amounts only.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("names people go by", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  /** A Venmo payment from `name`, as Plaid sends it (the note inside the name). */
  const venmoFrom = (name: string, amount: number, date: string) => d.arrive({ amount, name: `${name} "dinner"`, bankCategory: null, date, account: "venmo" });
  const matchOf = async (rowId: string) => {
    const { ledger } = await d.state();
    const row = ledger.rows.find((r) => r.id === rowId);
    return row ? senderMatch(ledger, row) : null;
  };

  test("S9 S10 a payment from Sam P paid back to Sam Park remembers Sam P is Sam Park; the next one from Sam P is his by itself", async () => {
    d = await december(testDb.db);
    const first = await venmoFrom("Sam P", 3000, "2026-12-20");
    expect(await matchOf(first)).toBeNull();
    const entry = await d.ok({ kind: "paidBackFor", paymentRowId: first, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 3000 }] });
    expect(entry.after).toContain("Sam P is Sam Park");
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Sam P", person: d.person("sam") }]);

    const second = await venmoFrom("SAM  P", 2000, "2026-12-22");
    expect(await matchOf(second)).toEqual({ person: d.person("sam"), how: "remembered" });
    // And the money-in card asks about his shares at once.
    expect(suggestPayback((await d.state()).ledger, second, NEW_YORK)?.person).toBe(d.person("sam"));
    // Linking it changes nothing about the name: nothing new to remember.
    const again = await d.ok({ kind: "paidBackFor", paymentRowId: second, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 2000 }] });
    expect(again.after).not.toContain("is Sam Park");
  });

  test("S9 Undo takes the remembered name back with the payback", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sam P", 3000, "2026-12-20");
    const entry = await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 3000 }] });
    const undone = await d.undo(entry.id);
    expect(undone.ok).toBe(true);
    expect((await d.state()).ledger.senderNames ?? []).toEqual([]);
    expect(await matchOf(payment)).toBeNull();
  });

  test("S11 someone new from the sender: Sam P added as Sam Pierce goes by Sam P", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sam P", 3000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { name: "Sam Pierce" }, picks: [{ rowId: d.row("whole-foods"), amount: 3000 }] });
    const state = await d.state();
    const pierce = state.ledger.people.find((p) => p.name === "Sam Pierce");
    expect(pierce).toBeDefined();
    expect(state.ledger.senderNames).toEqual([{ name: "Sam P", person: pierce?.id }]);
    // Added by the bank's own name: it's their name, nothing to remember.
    const other = await venmoFrom("Riley Fox", 1000, "2026-12-21");
    await d.ok({ kind: "paidBackFor", paymentRowId: other, from: { name: "Riley Fox" }, picks: [{ rowId: d.row("whole-foods"), amount: 1000 }] });
    expect((await d.state()).ledger.senderNames).toHaveLength(1);
  });

  test("S12 changing the match moves the name: one person per name", async () => {
    d = await december(testDb.db);
    const first = await venmoFrom("Sam P", 3000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: first, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 3000 }] });
    const second = await venmoFrom("Sam P", 2000, "2026-12-22");
    const entry = await d.ok({ kind: "paidBackFor", paymentRowId: second, from: { person: d.person("jordan") }, picks: [{ rowId: d.row("whole-foods"), amount: 2000 }] });
    expect(entry.after).toContain("Sam P is Jordan Lee");
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Sam P", person: d.person("jordan") }]);
    expect(await matchOf(first)).toEqual({ person: d.person("jordan"), how: "remembered" });
  });

  test("S14 only a name the row reads as a person is remembered, never a bank's own words", async () => {
    d = await december(testDb.db);
    const deposit = await d.arrive({ amount: 5000, name: "Mobile deposit", bankCategory: null, date: "2026-12-20", account: "checking" });
    await d.ok({ kind: "paidBackFor", paymentRowId: deposit, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 5000 }] });
    expect((await d.state()).ledger.senderNames ?? []).toEqual([]);
  });

  test("S13 forgetName: the name stops matching, with history and Undo; an unknown name is refused", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sam P", 3000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 3000 }] });
    const forgot = await d.ok({ kind: "forgetName", name: "sam p" });
    expect([forgot.what, forgot.before, forgot.after]).toEqual(["Goes by", "Sam P", "none"]);
    expect(await matchOf(payment)).toBeNull();
    await d.undo(forgot.id);
    expect(await matchOf(payment)).toEqual({ person: d.person("sam"), how: "remembered" });
    expect(await d.refused({ kind: "forgetName", name: "Nobody" })).toBe("Tab doesn't know that name");

  });

  test("S12 only an answer that says who sent it teaches a name: a link from a share or a person's page doesn't, nor does another person's own name", async () => {
    d = await december(testDb.db);
    const fromJordan = await venmoFrom("Jordan Lee", 1000, "2026-12-20");
    // From Alex's page (linkToPerson) and from his share's sheet (link, no sender): Jordan paid for Alex.
    await d.ok({ kind: "linkToPerson", paymentRowId: fromJordan, person: d.person("alex"), amount: 500 });
    expect((await d.state()).ledger.senderNames ?? []).toEqual([]);
    expect(await matchOf(fromJordan)).toEqual({ person: d.person("jordan"), how: "name" });
    // Even said on the card ("Who is this?": Alex), Jordan Lee stays Jordan's own name.
    const again = await venmoFrom("Jordan Lee", 1000, "2026-12-21");
    await d.ok({ kind: "paidBackFor", paymentRowId: again, from: { person: d.person("alex") }, picks: [{ rowId: d.row("whole-foods"), amount: 1000 }] });
    expect((await d.state()).ledger.senderNames ?? []).toEqual([]);
    // A link that says who sent it (the money-in card) teaches a name no one has.
    const fromSamP = await venmoFrom("Sam P", 1000, "2026-12-22");
    await d.ok({ kind: "splitEven", rowId: d.row("nov-whole-foods"), people: [ME, d.person("alex")] });
    const share = { rowId: d.row("nov-whole-foods"), person: d.person("alex") };
    await d.ok({ kind: "link", paymentRowId: fromSamP, picks: [{ share }] });
    expect((await d.state()).ledger.senderNames ?? []).toEqual([]);
    const fromSamP2 = await venmoFrom("Sam P", 1000, "2026-12-23");
    await d.ok({ kind: "link", paymentRowId: fromSamP2, picks: [{ share }], sender: d.person("alex") });
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Sam P", person: d.person("alex") }]);
  });

  test("S13 removing someone who's on nothing takes the names they go by with them, and Undo brings both back", async () => {
    d = await december(testDb.db);
    await d.ok({ kind: "createPerson", name: "Riley Stone" });
    const riley = (await d.state()).ledger.people.find((p) => p.name === "Riley Stone")?.id ?? "";
    const payment = await venmoFrom("Riles", 2000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { person: riley }, picks: [{ rowId: d.row("whole-foods"), amount: 2000 }] });
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Riles", person: riley }]);
    // Take Riley off the split: the payback comes loose, and Riley is on nothing, but still goes by Riles.
    await d.ok({ kind: "removePerson", rowId: d.row("whole-foods"), person: riley });
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Riles", person: riley }]);
    const removed = await d.ok({ kind: "deletePerson", id: riley });
    const after = await d.state();
    expect(after.ledger.people.some((p) => p.id === riley)).toBe(false);
    expect(after.ledger.senderNames ?? []).toEqual([]);
    expect((await d.undo(removed.id)).ok).toBe(true);
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Riles", person: riley }]);
  });

  test("S12 one person per name: someone who gets a remembered name as their own (new, or a rename) takes it, and an answer naming a third person leaves nothing stale", async () => {
    d = await december(testDb.db);
    const first = await venmoFrom("Sam P", 1000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: first, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 1000 }] });
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Sam P", person: d.person("sam") }]);
    // Someone new named exactly Sam P: the name is theirs now, in the same change.
    await d.ok({ kind: "createPerson", name: "Sam P" });
    const samP = (await d.state()).ledger.people.find((p) => p.name === "Sam P")?.id ?? "";
    expect((await d.state()).ledger.senderNames ?? []).toEqual([]);
    const next = await venmoFrom("Sam P", 1000, "2026-12-21");
    expect(await matchOf(next)).toEqual({ person: samP, how: "name" });

    // A rename takes a remembered name the same way.
    const riles = await venmoFrom("Riles", 1000, "2026-12-22");
    await d.ok({ kind: "paidBackFor", paymentRowId: riles, from: { person: d.person("jordan") }, picks: [{ rowId: d.row("whole-foods"), amount: 1000 }] });
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Riles", person: d.person("jordan") }]);
    await d.ok({ kind: "renamePerson", id: samP, name: "Riles" });
    expect((await d.state()).ledger.senderNames ?? []).toEqual([]);
  });

  test("S12 Undo can't bring back a name that's since become someone else's own, and says why", async () => {
    d = await december(testDb.db);
    const payment = await venmoFrom("Sam P", 1000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { person: d.person("sam") }, picks: [{ rowId: d.row("whole-foods"), amount: 1000 }] });
    const forgot = await d.ok({ kind: "forgetName", name: "Sam P" });
    await d.ok({ kind: "renamePerson", id: d.person("jordan"), name: "Sam P" });
    const undone = await d.undo(forgot.id);
    expect(undone).toEqual({ ok: false, error: expect.stringContaining("Sam P is someone of yours now, so payments from that name can't go back to Sam Park") });
    const next = await venmoFrom("Sam P", 1000, "2026-12-21");
    expect(await matchOf(next)).toEqual({ person: d.person("jordan"), how: "name" });
  });

  test("S13 undoing an old Add for someone who still goes by a name is refused in words, never a database error", async () => {
    d = await december(testDb.db);
    const added = await d.ok({ kind: "createPerson", name: "Riley Stone" });
    const riley = (await d.state()).ledger.people.find((p) => p.name === "Riley Stone")?.id ?? "";
    const payment = await venmoFrom("Riles", 2000, "2026-12-20");
    await d.ok({ kind: "paidBackFor", paymentRowId: payment, from: { person: riley }, picks: [{ rowId: d.row("whole-foods"), amount: 2000 }] });
    await d.ok({ kind: "removePerson", rowId: d.row("whole-foods"), person: riley });
    expect((await d.state()).ledger.senderNames).toEqual([{ name: "Riles", person: riley }]);
    const undone = await d.undo(added.id);
    expect(undone.ok).toBe(false);
    expect(undone.ok ? "" : undone.error).toContain("A name someone goes by belongs to someone who's gone");
  });
});
