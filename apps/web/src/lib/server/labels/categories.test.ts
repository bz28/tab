import { schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { unmapArchived } from "./defaults";
import { december, type December } from "./test-helpers";

/**
 * Categories through the one write path, on the made-up December: archiving
 * moves the bank's categories that land there (new payments never land in an
 * archived category), merge, and maps from before that rule. Named by case ID
 * (docs/test_cases.md, section P).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("categories", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => (d = await december(testDb.db));
  const categoryOf = async (rowId: string) => (await d.view()).rows.find((r) => r.row.id === rowId)?.labels.categoryId ?? null;
  const newCategory = async (name: string, parentId: string | null = null) => {
    const entry = await d.ok({ kind: "createCategory", name, parentId, color: "blue" });
    return entry.entityId;
  };

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  test("P20 archive Travel: the bank's Travel moves to No category in the same change; old payments keep Travel; one Undo puts both back", async () => {
    await fresh();
    const travel = d.category("travel");
    expect((await d.state()).bankMap["TRAVEL"]).toBe(travel);
    const amtrak = await d.arrive({ amount: -6400, name: "Amtrak", bankCategory: "TRAVEL", date: "2026-12-20" });
    expect(await categoryOf(amtrak)).toBe(travel);
    const entry = await d.ok({ kind: "archiveCategory", id: travel, archived: true });
    expect(entry).toMatchObject({ what: "Archived", before: "Travel", after: "Travel; the bank's Travel now lands in No category" });
    expect(entry.patches.map((p) => p.slot.k).sort()).toEqual(expect.arrayContaining(["bankMap", "category"]));
    const state = await d.state();
    expect(state.bankMap["TRAVEL"]).toBeNull();
    // A new Travel purchase lands in no category, never in the archived one.
    const flight = await d.arrive({ amount: -18000, name: "JetBlue", bankCategory: "TRAVEL", date: "2026-12-28" });
    expect(await categoryOf(flight)).toBeNull();
    // A payment already here, untouched, keeps Travel.
    expect(await categoryOf(amtrak)).toBe(travel);
    // One Undo: Travel is back, and so is where the bank's Travel lands.
    const undone = await d.undo(entry.id);
    expect(undone.ok).toBe(true);
    const back = await d.state();
    expect(back.categories.find((c) => c.id === travel)?.archived).toBe(false);
    expect(back.bankMap["TRAVEL"]).toBe(travel);
  });

  test("P21 archive Bars and send the bank's Bars to Restaurants: new bar payments land in Restaurants; a pick inside what's archived is refused", async () => {
    await fresh();
    const bars = d.category("bars");
    expect(await d.refused({ kind: "archiveCategory", id: bars, archived: true, bankTo: bars })).toBe("Pick a category outside Bars for the bank's to land in");
    await d.ok({ kind: "archiveCategory", id: d.category("gifts"), archived: true });
    expect(await d.refused({ kind: "archiveCategory", id: bars, archived: true, bankTo: d.category("gifts") })).toBe("Gifts is archived: bring it back to use it");
    const entry = await d.ok({ kind: "archiveCategory", id: bars, archived: true, bankTo: d.category("restaurants") });
    expect(entry.after).toBe("Bars; the bank's Bars now lands in Restaurants");
    const id = await d.arrive({ amount: -2400, name: "Dead Rabbit", bankCategory: "BARS", date: "2026-12-29" });
    expect(await categoryOf(id)).toBe(d.category("restaurants"));
    expect(await categoryOf(d.row("nye-bar"))).toBe(bars);
  });

  test("P42 archive a subcategory with no pick: the bank's words in it go to the category it sits under, never No category", async () => {
    await fresh();
    const bars = d.category("bars");
    const restaurants = d.category("restaurants");
    await d.ok({ kind: "setParent", id: bars, parentId: restaurants });
    const entry = await d.ok({ kind: "archiveCategory", id: bars, archived: true });
    expect(entry.after).toBe("Bars; the bank's Bars now lands in Restaurants");
    expect((await d.state()).bankMap["BARS"]).toBe(restaurants);
    // No category only when you pick it.
    await d.undo(entry.id);
    await d.ok({ kind: "archiveCategory", id: bars, archived: true, bankTo: null });
    expect((await d.state()).bankMap["BARS"]).toBeNull();
  });

  test("P22 the bank map never points at an archived category: mapping to one is refused, and so is an undo that would leave one", async () => {
    await fresh();
    const travel = d.category("travel");
    await d.ok({ kind: "archiveCategory", id: travel, archived: true });
    expect(await d.refused({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: travel })).toBe("Travel is archived: bring it back to use it");
    const broughtBack = await d.ok({ kind: "archiveCategory", id: travel, archived: false });
    // Bringing it back leaves the bank map as it is.
    expect((await d.state()).bankMap["TRAVEL"]).toBeNull();
    await d.ok({ kind: "mapBankCategory", name: "TRAVEL", categoryId: travel });
    const undone = await d.undo(broughtBack.id);
    expect(undone.ok ? "" : undone.error).toBe("The bank's Travel lands in Travel, which would be archived: move it to another category first");
  });

  test("P23 archive a parent: the categories under it go too, with their bank categories; bringing it back brings them back; one under it can't come back alone", async () => {
    await fresh();
    const food = await newCategory("Food & drink");
    await d.ok({ kind: "setParent", id: d.category("bars"), parentId: food });
    await d.ok({ kind: "setParent", id: d.category("restaurants"), parentId: food });
    const entry = await d.ok({ kind: "archiveCategory", id: food, archived: true });
    expect(entry.after).toBe("Food & drink; the bank's 2 categories now land in No category");
    let state = await d.state();
    for (const id of [food, d.category("bars"), d.category("restaurants")]) expect(state.categories.find((c) => c.id === id)?.archived).toBe(true);
    expect(state.bankMap["BARS"]).toBeNull();
    expect(state.bankMap["RESTAURANTS"]).toBeNull();
    expect(await d.refused({ kind: "archiveCategory", id: d.category("bars"), archived: false })).toBe("Bars sits under Food & drink: bring back Food & drink instead");
    await d.ok({ kind: "archiveCategory", id: food, archived: false });
    state = await d.state();
    for (const id of [food, d.category("bars"), d.category("restaurants")]) expect(state.categories.find((c) => c.id === id)?.archived).toBe(false);
  });

  test("P24 merge: never into an archived category; Entertainment into Concerts moves its payments, the bank's Entertainment and what sits under it", async () => {
    await fresh();
    await d.ok({ kind: "archiveCategory", id: d.category("gifts"), archived: true });
    expect(await d.refused({ kind: "mergeCategory", from: d.category("entertainment"), into: d.category("gifts") })).toBe("Gifts is archived: bring it back to merge into it");
    const shows = await newCategory("Shows", d.category("entertainment"));
    const entry = await d.ok({ kind: "mergeCategory", from: d.category("entertainment"), into: d.category("concerts") });
    expect(entry).toMatchObject({ what: "Merged", before: "Entertainment", after: "Concerts" });
    const state = await d.state();
    expect(state.bankMap["ENTERTAINMENT"]).toBe(d.category("concerts"));
    expect(state.categories.find((c) => c.id === shows)?.parentId).toBe(d.category("concerts"));
    expect(await categoryOf(d.row("tickets"))).toBe(d.category("concerts"));
    const id = await d.arrive({ amount: -4500, name: "Bowery Ballroom", bankCategory: "ENTERTAINMENT", date: "2026-12-27" });
    expect(await categoryOf(id)).toBe(d.category("concerts"));
  });

  test("G22 merge moves rows as the bank labeled them without writing on them: they stay as is, their type still the bank's", async () => {
    await fresh();
    const bought = await d.arrive({ amount: -4500, name: "Made-up Comedy Club", bankCategory: "ENTERTAINMENT", date: "2026-12-20" });
    const back = await d.arrive({ amount: 1500, name: "Made-up Comedy Club", bankCategory: "ENTERTAINMENT", date: "2026-12-21" });
    const entry = await d.ok({ kind: "mergeCategory", from: d.category("entertainment"), into: d.category("concerts") });
    const rows = (await d.view()).rows;
    for (const [id, type] of [[bought, "Spending"], [back, "Refund"]] as const) {
      const v = rows.find((r) => r.row.id === id);
      expect(v).toMatchObject({ asIs: true, labels: { type, categoryId: d.category("concerts") } });
    }
    // Nothing of yours was written on them: no labels row, and the merge's history touches none of them.
    const written = await withUser(testDb.db, d.userId, (tx) => tx.select({ id: s.labels.transactionId }).from(s.labels).where(eq(s.labels.userId, d.userId)));
    expect(written.map((r) => r.id)).not.toContain(bought);
    expect(written.map((r) => r.id)).not.toContain(back);
    expect(entry.patches.some((p) => "rowId" in p.slot && (p.slot.rowId === bought || p.slot.rowId === back))).toBe(false);
    // Undo puts them back in Entertainment, still as is.
    expect((await d.undo(entry.id)).ok).toBe(true);
    const after = (await d.view()).rows;
    for (const id of [bought, back]) expect(after.find((r) => r.row.id === id)).toMatchObject({ asIs: true, labels: { categoryId: d.category("entertainment") } });
  });

  test("P25 a map from before the rule (Travel archived while the bank's Travel still landed there) moves to No category at the next sync, as the sync, once", async () => {
    await fresh();
    const travel = d.category("travel");
    // The old way: archived with nothing moved (only a test writes the table straight).
    await withUser(testDb.db, d.userId, (tx) => tx.update(s.categories).set({ archived: true }).where(and(eq(s.categories.userId, d.userId), eq(s.categories.id, travel))));
    expect((await d.state()).bankMap["TRAVEL"]).toBe(travel);
    const keptBefore = (await d.view()).rows.filter((r) => r.row.bankCategory === "TRAVEL").map((r) => r.labels.categoryId);
    expect(await withUser(testDb.db, d.userId, (tx) => unmapArchived(tx, d.userId))).toBe(1);
    const view = await d.view();
    expect(view.state.bankMap["TRAVEL"]).toBeNull();
    // Payments already here keep Travel; the change is in history, by the sync.
    expect(view.rows.filter((r) => r.row.bankCategory === "TRAVEL").map((r) => r.labels.categoryId)).toEqual(keptBefore);
    const [event] = await withUser(testDb.db, d.userId, (tx) =>
      tx.select({ actor: s.labelEvents.actor, what: s.labelEvents.what }).from(s.labelEvents).where(eq(s.labelEvents.userId, d.userId)).orderBy(s.labelEvents.createdAt),
    ).then((rows) => rows.slice(-1));
    expect(event).toEqual({ actor: "sync", what: "Bank's Travel" });
    // Nothing left to move: running it again changes nothing.
    expect(await withUser(testDb.db, d.userId, (tx) => unmapArchived(tx, d.userId))).toBe(0);
  });
});
