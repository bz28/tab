import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME, leftOnPayment, openOn, owedToYou } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { personSheet } from "@/lib/labels/sheets";

import { december, type December } from "./test-helpers";
import { history } from "./write-path";

/**
 * Undoing a link through the write path, against a real Postgres: a share a payback made is recorded on the share
 * (stored, read back), and "They weren't in this" unlinks and takes it off in one change, with one Undo.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("O. Undoing a link", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  /** Pietro's Pizzeria −$60.00 on the card, and Sam's Venmo +$20.00 that says it paid for it. */
  async function samPaidForPietros() {
    d = await december(testDb.db);
    const pietros = await d.arrive({ amount: -6000, name: "Pietro's Pizzeria", bankCategory: "FOOD_AND_DRINK", date: "2026-12-20" });
    const venmo = await d.arrive({ amount: 2000, name: "Sam Park", bankCategory: null, date: "2026-12-22", account: "venmo" });
    const before = await d.state();
    await d.ok({ kind: "paidBackFor", paymentRowId: venmo, from: { person: d.person("sam") }, picks: [{ rowId: pietros, amount: 2000 }] });
    return { pietros, venmo, before, sam: { rowId: pietros, person: d.person("sam") } };
  }

  test("O1 the share a payback made says so, stored and read back; another share never does", async () => {
    const { pietros, venmo } = await samPaidForPietros();
    const state = await d.state();
    expect(state.ledger.labels[pietros]?.shares).toEqual([
      { person: ME, amount: -4000 },
      { person: d.person("sam"), amount: -2000, madeBy: venmo },
    ]);
    // A split you make yourself keeps it on Sam's share (he's still on the row), and adds none.
    await d.ok({ kind: "splitCustom", rowId: pietros, shares: [{ person: ME, amount: -3000 }, { person: d.person("sam"), amount: -2000 }, { person: d.person("jordan"), amount: -1000 }] });
    const split = (await d.state()).ledger.labels[pietros]?.shares;
    expect(split?.map((s) => s.madeBy)).toEqual([undefined, venmo, undefined]);
  });

  test("O1 They weren't in this: one change unlinks and takes Sam off Pietro's, and one Undo brings both back", async () => {
    const { pietros, venmo, before, sam } = await samPaidForPietros();
    const paid = await d.state();
    const entry = await d.ok({ kind: "unlink", paymentRowId: venmo, share: sam, takeShare: true });
    expect(entry.what).toBe("Unlinked");
    expect(entry.before).toBe("Sam Park's $20.00 on Pietro's Pizzeria");
    expect(entry.after).toBe("Sam Park taken off Pietro's Pizzeria");
    const after = await d.state();
    expect(after.ledger.labels[pietros]?.shares).toEqual([{ person: ME, amount: -6000 }]);
    expect(after.ledger.settlements).toEqual(before.ledger.settlements);
    expect(leftOnPayment(after.ledger, venmo)).toBe(2000);
    expect(owedToYou(after.ledger)).toEqual(owedToYou(before.ledger));
    expect(check(after.ledger)).toEqual([]);
    // One Undo: the share and its link are back, exactly.
    const undone = await d.undo(entry.id);
    expect(undone.ok).toBe(true);
    const back = await d.state();
    expect(back.ledger.labels[pietros]).toEqual(paid.ledger.labels[pietros]);
    expect(back.ledger.settlements).toEqual(paid.ledger.settlements);
    expect(openOn(back.ledger, sam)).toBe(0);
  });

  test("O1 Just unlink: Sam's share stays and he owes it; it's simply his now, and Undo links it again", async () => {
    const { pietros, venmo, sam } = await samPaidForPietros();
    const entry = await d.ok({ kind: "unlink", paymentRowId: venmo, share: sam });
    const after = await d.state();
    expect(after.ledger.labels[pietros]?.shares).toEqual([
      { person: ME, amount: -4000 },
      { person: d.person("sam"), amount: -2000 },
    ]);
    expect(openOn(after.ledger, sam)).toBe(2000);
    await d.undo(entry.id);
    const back = await d.state();
    expect(back.ledger.labels[pietros]?.shares[1]).toEqual({ person: d.person("sam"), amount: -2000, madeBy: venmo });
    expect(openOn(back.ledger, sam)).toBe(0);
  });

  test("O3 taking a share off with a link is only for a share that link made: anything else is refused, and writes nothing", async () => {
    d = await december(testDb.db);
    // Alex's $70 Venmo is linked to his share of Ticketmaster, which you split yourself.
    const tickets = d.row("tickets");
    await d.ok({ kind: "splitCustom", rowId: tickets, shares: [{ person: ME, amount: -6000 }, { person: d.person("alex"), amount: -7000 }, { person: d.person("sam"), amount: -7000 }] });
    const alex = d.share("tickets", "alex");
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-tickets"), picks: [{ share: alex }] });
    const before = await d.state();
    expect(await d.refused({ kind: "unlink", paymentRowId: d.row("venmo-alex-tickets"), share: alex, takeShare: true })).toBe(
      "That share wasn't added by this payment, so it stays: just unlink it",
    );
    expect((await d.state()).ledger).toEqual(before.ledger);
  });

  test("O2 making Sam's Venmo Income: They weren't in these takes the shares it made off in the same change; otherwise they stay, owed", async () => {
    const { pietros, venmo, sam } = await samPaidForPietros();
    const paid = await d.state();
    const kept = await d.ok({ kind: "setType", rowId: venmo, type: "Income" });
    let state = await d.state();
    expect(state.ledger.labels[pietros]?.shares.length).toBe(2);
    expect(openOn(state.ledger, sam)).toBe(2000);
    await d.undo(kept.id);
    const taken = await d.ok({ kind: "setType", rowId: venmo, type: "Income", takeShares: true });
    expect(taken.after).toBe("Income, filed under Income, Sam Park taken off Pietro's Pizzeria");
    state = await d.state();
    expect(state.ledger.labels[pietros]?.shares).toEqual([{ person: ME, amount: -6000 }]);
    expect(state.ledger.labels[venmo]?.type).toBe("Income");
    expect(state.loose[venmo]).toBeUndefined();
    await d.undo(taken.id);
    state = await d.state();
    expect(state.ledger.labels[pietros]).toEqual(paid.ledger.labels[pietros]);
    expect(state.ledger.settlements).toEqual(paid.ledger.settlements);
  });

  test("O10 a split purchase made a Transfer: its history names the link that came loose, the payment's history names the purchase, and the person's page says so", async () => {
    d = await december(testDb.db);
    const carota = await d.arrive({ amount: -4500, name: "Via Carota", bankCategory: "FOOD_AND_DRINK", date: "2026-12-20" });
    const venmo = await d.arrive({ amount: 7000, name: "Sam Park", bankCategory: null, date: "2026-12-22", account: "venmo" });
    await d.ok({ kind: "splitEven", rowId: carota, people: [ME, d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: carota, person: d.person("sam") } }] });
    const entry = await d.ok({ kind: "setType", rowId: carota, type: "Transfer" });
    expect(entry.after).toBe("Transfer, Sam Park's $22.50 link came loose");
    const state = await d.state();
    expect(state.ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === venmo)).toBe(false);
    expect(state.loose[venmo]).toEqual([{ kind: "link", share: { rowId: carota, person: d.person("sam") }, amount: 2250 }]);
    // On the payment's history too (the entry touched it), and on Sam's page, with where to link it again.
    expect((await history(testDb.db, d.userId, venmo)).map((e) => e.id)).toContain(entry.id);
    const sam = personSheet(state, d.person("sam"));
    expect(sam?.items.filter((i) => i.kind === "loose")).toEqual([
      expect.objectContaining({ words: "Sam Park's $22.50 payback is no longer linked: the share it paid (Via Carota) changed", relink: `/activity/${venmo}/link` }),
    ]);
    // One Undo puts the split and the link back, and the flag goes.
    await d.undo(entry.id);
    const back = await d.state();
    expect(back.ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === venmo)).toBe(true);
    expect(back.loose[venmo]).toBeUndefined();
  });

  test("O10 undoing a split after a payback was linked to it: the payback lets go by the same step, flagged and named, never left on a share that's gone", async () => {
    d = await december(testDb.db);
    const carota = await d.arrive({ amount: -4500, name: "Via Carota", bankCategory: "FOOD_AND_DRINK", date: "2026-12-20" });
    const venmo = await d.arrive({ amount: 2250, name: "Sam Park", bankCategory: null, date: "2026-12-22", account: "venmo" });
    const split = await d.ok({ kind: "splitEven", rowId: carota, people: [ME, d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: carota, person: d.person("sam") } }] });
    const undone = await d.undo(split.id);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    // The split's own words, in their order; what undoing it let go of is the undo's own, in its own field (G23).
    expect(undone.entry).toMatchObject({ what: "Split", undid: true, before: split.before, after: split.after, letGo: "Sam Park's $22.50 link came loose" });
    // Undoing the undo is the split again, in its own words: the link comes back, and nothing says it came loose.
    const redo = await d.undo(undone.entry?.id ?? "");
    if (!redo.ok || !redo.entry) throw new Error("redo refused");
    expect(redo.entry).toMatchObject({ what: "Split", before: split.before, after: split.after });
    expect(redo.entry.letGo).toBeUndefined();
    expect(redo.entry.undid).toBeUndefined();
    expect((await d.state()).ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === venmo)).toBe(true);
    await d.undo(redo.entry.id);
    const state = await d.state();
    expect(state.ledger.labels[carota]).toBeUndefined();
    expect(state.ledger.settlements.filter((s) => s.kind === "link" && s.paymentRowId === venmo)).toEqual([]);
    expect(state.loose[venmo]).toEqual([{ kind: "link", share: { rowId: carota, person: d.person("sam") }, amount: 2250 }]);
    expect(check(state.ledger)).toEqual([]);
  });

  test("G23 undoing a redo that let a link go says only what it did: the link comes back, and no 'came loose' words carry over", async () => {
    d = await december(testDb.db);
    const carota = await d.arrive({ amount: -4500, name: "Via Carota", bankCategory: "FOOD_AND_DRINK", date: "2026-12-20" });
    const venmo = await d.arrive({ amount: 2250, name: "Sam Park", bankCategory: null, date: "2026-12-22", account: "venmo" });
    await d.ok({ kind: "splitEven", rowId: carota, people: [ME, d.person("sam")] });
    const justMe = await d.ok({ kind: "justMe", rowId: carota });
    const undone = await d.undo(justMe.id);
    if (!undone.ok || !undone.entry) throw new Error("undo refused");
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: { rowId: carota, person: d.person("sam") } }] });
    // The redo (just you again) lets Sam's link go, and says so.
    const redo = await d.undo(undone.entry.id);
    if (!redo.ok || !redo.entry) throw new Error("redo refused");
    expect(redo.entry).toMatchObject({ what: justMe.what, after: justMe.after, letGo: "Sam Park's $22.50 link came loose" });
    // Undoing the redo puts the link back: its words are the change's own, with nothing about a link coming loose.
    const back = await d.undo(redo.entry.id);
    if (!back.ok || !back.entry) throw new Error("undo of the redo refused");
    expect(back.entry).toMatchObject({ what: justMe.what, undid: true, before: justMe.before, after: justMe.after });
    expect(back.entry.letGo).toBeUndefined();
    expect((await d.state()).ledger.settlements.some((s) => s.kind === "link" && s.paymentRowId === venmo)).toBe(true);
  });

  test("O11 a linked payback made a Refund: its links come off by the same step as a new type's, and They weren't in these takes the share it made off too", async () => {
    const { pietros, venmo } = await samPaidForPietros();
    const charge = await d.arrive({ amount: -9000, name: "Ugg", bankCategory: null, date: "2026-12-15" });
    const entry = await d.ok({ kind: "refund", rowId: venmo, of: charge, takeShares: true });
    expect(entry.after).toBe("Refund of Ugg −$90.00, Sam Park taken off Pietro's Pizzeria");
    const state = await d.state();
    expect(state.ledger.labels[pietros]?.shares).toEqual([{ person: ME, amount: -6000 }]);
    expect(state.loose[venmo]).toBeUndefined();
  });

  test("O12 a link that comes off any way but Unlink (Make it Income: they still owe) leaves Sam's share simply his: linked again, Unlink asks nothing", async () => {
    const { pietros, venmo, sam } = await samPaidForPietros();
    const income = await d.ok({ kind: "setType", rowId: venmo, type: "Income" });
    const after = await d.state();
    expect(after.ledger.labels[pietros]?.shares[1]).toEqual({ person: d.person("sam"), amount: -2000 });
    // What the history says came loose is flagged, to link again: the same as a refund's (round 2).
    expect(income.after).toBe("Income, filed under Income, Sam Park's $20.00 link came loose");
    expect(after.loose[venmo]).toEqual([{ kind: "link", share: sam, amount: 2000 }]);
    await d.ok({ kind: "link", paymentRowId: venmo, picks: [{ share: sam }] });
    expect(await d.refused({ kind: "unlink", paymentRowId: venmo, share: sam, takeShare: true })).toMatch(/wasn't added by this payment/);
  });

  test("O10 on another payment's history, a change is named by which row it was made on, by identity, with its day when the names match", async () => {
    const { pietros, venmo, sam } = await samPaidForPietros();
    const second = await d.arrive({ amount: 500, name: "Sam Park", bankCategory: null, date: "2026-12-25", authorizedDate: "2026-12-24", account: "venmo" });
    await d.ok({ kind: "splitCustom", rowId: pietros, shares: [{ person: ME, amount: -3500 }, { person: d.person("sam"), amount: -2500 }] });
    await d.ok({ kind: "link", paymentRowId: second, picks: [{ share: sam, amount: 500 }] });
    const taken = await d.ok({ kind: "unlink", paymentRowId: venmo, share: sam, takeShare: true });
    const shown = await d.historyShown(second);
    // The day every screen dates it by (the purchase day), as they write it.
    expect(shown.find((e) => e.id === taken.id)?.on).toBe("Sam Park · Dec 22");
    // The bank drops that Venmo (a pending one it swapped out): still found as the state holds it, named and dated (round 4).
    await d.dropByBank(venmo);
    expect((await d.historyShown(second)).find((e) => e.id === taken.id)?.on).toBe("Sam Park · Dec 22");
    // Its own history never names itself.
    expect((await d.historyShown(venmo)).find((e) => e.id === taken.id)?.on).toBeUndefined();
  });

  test("O10 a change made on an older version of another row is still named on this one's history, at that row's current version", async () => {
    const { pietros, venmo } = await samPaidForPietros();
    const retype = await d.ok({ kind: "setType", rowId: pietros, type: "Transfer" });
    await d.nextVersion(pietros);
    expect((await d.historyShown(venmo)).find((e) => e.id === retype.id)?.on).toBe("Pietro's Pizzeria");
  });
});
