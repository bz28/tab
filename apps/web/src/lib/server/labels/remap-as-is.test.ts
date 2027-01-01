import { schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { asIsType, changedByYou } from "@tab/ledger";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { backToAsIs } from "./defaults";
import { december, writeOldRemap, type December } from "./test-helpers";
import { carryLabels } from "@/lib/server/plaid/carry";

/**
 * A remap, an archive or a merge keeps the past where it was without writing labels (`landed`), so a row you never
 * labeled stays as the bank labeled it, its type the bank's; and labels older remaps wrote come off (`backToAsIs`),
 * read from your history, never over yours. Named by case ID (docs/test_cases.md, section P).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("remaps keep rows as is", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  const fresh = async () => (d = await december(testDb.db));
  const viewOf = async (rowId: string) => {
    const v = (await d.view()).rows.find((r) => r.row.id === rowId);
    if (!v) throw new Error("no row");
    return v;
  };
  /** A concert you never labeled, the bank's Entertainment. */
  const show = (name = "Bowery Ballroom") => d.arrive({ amount: -5500, name, bankCategory: "ENTERTAINMENT", date: "2026-12-27" });
  const cardPayment = () =>
    d.arrive({ amount: -50000, name: "Payment to Chase card ending in 8811", bankCategory: "LOAN_PAYMENTS", date: "2026-12-16", account: "checking", raw: { personal_finance_category: { detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" } } });

  const oldRemap = (rowId: string, type: "Spending" | "Transfer", categoryId: string | null, kind?: string) => writeOldRemap(testDb.db, d.userId, rowId, type, categoryId, kind);

  /**
   * The bank's next version of a row, as the sync stores it: the new version, what's on the old one carried over
   * (`carryLabels`, which moves only rows with something on them), then the old one steps down. The new version's id.
   */
  const bankChanges = (rowId: string) =>
    withUser(testDb.db, d.userId, async (tx) => {
      const [old] = await tx.select().from(s.transactions).where(eq(s.transactions.id, rowId));
      if (!old) throw new Error("no row");
      const { id: _, createdAt: _c, supersededById: _s, ...rest } = old;
      const [next] = await tx.insert(s.transactions).values({ ...rest, version: old.version + 1 }).returning({ id: s.transactions.id });
      if (!next) throw new Error("no next version");
      expect(await carryLabels(tx, d.userId, [{ fromRowId: rowId, toRowId: next.id }])).toBe(1);
      await tx.update(s.transactions).set({ supersededById: next.id }).where(eq(s.transactions.id, rowId));
      return next.id;
    });

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  test("P43 map the bank's Entertainment to Concerts: a show already here keeps Entertainment with no labels of yours, as is, its type the bank's; one Undo", async () => {
    await fresh();
    const tickets = await show();
    const entertainment = d.category("entertainment");
    const entry = await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("concerts") });
    // Nothing of yours is written: the row keeps where it landed, in a slot of its own.
    expect(entry.patches.map((p) => p.slot.k)).not.toContain("labels");
    expect(entry.patches.find((p) => p.slot.k === "landed" && p.slot.rowId === tickets)).toMatchObject({ before: undefined, after: entertainment });
    const state = await d.state();
    expect(state.ledger.labels[tickets]).toBeUndefined();
    expect(changedByYou(state.ledger, { id: tickets })).toBe(false);
    const v = await viewOf(tickets);
    expect(v.asIs).toBe(true);
    expect(v.labels).toMatchObject({ type: asIsType(v.row), categoryId: entertainment });
    // History names the row, so its own history shows the remap.
    expect(entry.rows).toContain(tickets);
    // One Undo puts the map back, and the row follows it again with nothing kept.
    expect((await d.undo(entry.id)).ok).toBe(true);
    const back = await d.state();
    expect(back.landed[tickets]).toBeUndefined();
    expect((await viewOf(tickets)).labels.categoryId).toBe(entertainment);
  });

  test("P43 archive Travel: a Travel payment already here keeps Travel and stays as is; a row you labeled keeps your label", async () => {
    await fresh();
    const travel = d.category("travel");
    const amtrak = await d.arrive({ amount: -6400, name: "Amtrak", bankCategory: "TRAVEL", date: "2026-12-20" });
    const uber = await d.arrive({ amount: -2200, name: "Uber", bankCategory: "TRAVEL", date: "2026-12-21" });
    await d.ok({ kind: "setType", rowId: uber, type: "Spending" });
    const before = (await d.state()).ledger.labels[uber];
    await d.ok({ kind: "archiveCategory", id: travel, archived: true });
    const state = await d.state();
    expect(state.ledger.labels[amtrak]).toBeUndefined();
    expect(state.landed[amtrak]).toBe(travel);
    expect((await viewOf(amtrak)).asIs).toBe(true);
    expect((await viewOf(amtrak)).labels.categoryId).toBe(travel);
    // Yours isn't a row a remap keeps: your labels are as you left them.
    expect(state.ledger.labels[uber]).toEqual(before);
    expect(state.landed[uber]).toBeUndefined();
  });

  test("P44 merge Entertainment into Concerts after a remap kept a show in Entertainment: it moves to Concerts, still as is", async () => {
    await fresh();
    const tickets = await show();
    await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("travel") });
    expect((await d.state()).landed[tickets]).toBe(d.category("entertainment"));
    await d.ok({ kind: "mergeCategory", from: d.category("entertainment"), into: d.category("concerts") });
    const state = await d.state();
    expect(state.landed[tickets]).toBe(d.category("concerts"));
    expect(state.ledger.labels[tickets]).toBeUndefined();
    expect((await viewOf(tickets)).labels.categoryId).toBe(d.category("concerts"));
  });

  test("P45 the bank sends a new version of a row a remap kept: the kept category moves with it, and it stays as is", async () => {
    await fresh();
    const tickets = await show();
    await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("concerts") });
    const next = await bankChanges(tickets);
    const state = await d.state();
    expect(state.landed[next]).toBe(d.category("entertainment"));
    expect(state.landed[tickets]).toBeUndefined();
    expect(changedByYou(state.ledger, { id: next })).toBe(false);
    expect((await viewOf(next)).labels.categoryId).toBe(d.category("entertainment"));
  });

  test("P46 changedByYou: as is, kept by a remap, then a category you pick, then Undo", async () => {
    await fresh();
    const tickets = await show();
    expect(changedByYou((await d.state()).ledger, { id: tickets })).toBe(false);
    await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("concerts") });
    expect(changedByYou((await d.state()).ledger, { id: tickets })).toBe(false);
    const picked = await d.ok({ kind: "setCategory", rowId: tickets, categoryId: d.category("concerts") });
    expect(changedByYou((await d.state()).ledger, { id: tickets })).toBe(true);
    expect((await viewOf(tickets)).asIs).toBe(false);
    expect((await d.undo(picked.id)).ok).toBe(true);
    const state = await d.state();
    expect(changedByYou(state.ledger, { id: tickets })).toBe(false);
    // Back where the remap kept it.
    expect((await viewOf(tickets)).labels.categoryId).toBe(d.category("entertainment"));
  });

  test("P47 labels an older remap wrote come off: same category, the bank's type again, one history entry, one Undo; yours stay", async () => {
    await fresh();
    const bills = d.category("fees");
    const pay = await cardPayment();
    expect(asIsType((await viewOf(pay)).row)).toBe("Transfer");
    // An older remap froze it as Spending in Bills.
    await oldRemap(pay, "Spending", bills);
    // And one you labeled after a remap: Whole Foods, whose category you then picked yourself.
    const wholeFoods = await d.arrive({ amount: -8640, name: "Whole Foods", bankCategory: "GROCERIES", date: "2026-12-26" });
    await oldRemap(wholeFoods, "Spending", d.category("groceries"));
    await d.ok({ kind: "setCategory", rowId: wholeFoods, categoryId: d.category("restaurants") });
    const yours = (await d.state()).ledger.labels[wholeFoods];
    expect((await viewOf(pay)).labels.type).toBe("Spending");

    const moved = await withUser(testDb.db, d.userId, (tx) => backToAsIs(tx, d.userId));
    expect(moved).toBe(1);
    const state = await d.state();
    expect(state.ledger.labels[pay]).toBeUndefined();
    expect(changedByYou(state.ledger, { id: pay })).toBe(false);
    const v = await viewOf(pay);
    expect(v.labels).toMatchObject({ type: "Transfer", categoryId: bills });
    expect(state.landed[pay]).toBe(bills);
    expect(state.ledger.labels[wholeFoods]).toEqual(yours);
    // In history as the sync, on the row's own history.
    const [entry] = await withUser(testDb.db, d.userId, (tx) =>
      tx.select().from(s.labelEvents).where(and(eq(s.labelEvents.userId, d.userId), eq(s.labelEvents.entity, "backToAsIs"))),
    );
    expect(entry).toMatchObject({ actor: "sync", what: "As the bank labeled it", beforeWords: "1 payment with a type a category change wrote" });
    // Nothing to do the second time.
    expect(await withUser(testDb.db, d.userId, (tx) => backToAsIs(tx, d.userId))).toBe(0);
    // One Undo puts the old labels back, and they're yours now: a later merge (which moves labels) doesn't bring it back.
    expect((await d.undo(entry?.id ?? "")).ok).toBe(true);
    expect((await viewOf(pay)).labels.type).toBe("Spending");
    const restored = (await d.state()).ledger.labels[pay];
    await d.ok({ kind: "mergeCategory", from: bills, into: d.category("gifts") });
    expect(await withUser(testDb.db, d.userId, (tx) => backToAsIs(tx, d.userId))).toBe(0);
    expect((await d.state()).ledger.labels[pay]).toEqual({ ...restored, categoryId: d.category("gifts") });
  });

  test("P43 a category you pick on a row a remap kept takes the kept one off (nothing hidden points at a category); Undo puts it back", async () => {
    await fresh();
    const made = await d.ok({ kind: "createCategory", name: "Shows", parentId: null, color: "blue" });
    const shows = made.entityId;
    await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: shows });
    const row = await show();
    expect((await viewOf(row)).labels.categoryId).toBe(shows);
    await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("concerts") });
    expect((await d.state()).landed[row]).toBe(shows);
    const picked = await d.ok({ kind: "setCategory", rowId: row, categoryId: d.category("gifts") });
    expect((await d.state()).landed[row]).toBeUndefined();
    // Undo the pick: kept in Shows again, as is.
    expect((await d.undo(picked.id)).ok).toBe(true);
    expect((await d.state()).landed[row]).toBe(shows);
    await d.ok({ kind: "setCategory", rowId: row, categoryId: d.category("gifts") });
    // Nothing hidden under your label points at Shows (a later undo of Shows itself can't trip over it).
    expect(Object.values((await d.state()).landed)).not.toContain(shows);
  });

  test("P47 Undo of Tab putting a row back as is still works after a remap has kept that row since", async () => {
    await fresh();
    const row = await show();
    await oldRemap(row, "Spending", d.category("entertainment"));
    await withUser(testDb.db, d.userId, (tx) => backToAsIs(tx, d.userId));
    const [entry] = await withUser(testDb.db, d.userId, (tx) =>
      tx.select().from(s.labelEvents).where(and(eq(s.labelEvents.userId, d.userId), eq(s.labelEvents.entity, "backToAsIs"))),
    );
    // Its category was where the map puts it, so nothing was kept then; this remap keeps it now.
    await d.ok({ kind: "mapBankCategory", name: "ENTERTAINMENT", categoryId: d.category("concerts") });
    expect((await d.state()).landed[row]).toBe(d.category("entertainment"));
    const undone = await d.undo(entry?.id ?? "");
    expect(undone.ok ? "" : undone.error).toBe("");
    const state = await d.state();
    expect(state.ledger.labels[row]).toMatchObject({ type: "Spending", categoryId: d.category("entertainment") });
    expect(state.landed[row]).toBeUndefined();
  });

  test("P47 labels carried to a row's next version, and an older merge's, come off; labels an Undo of yours put back stay", async () => {
    await fresh();
    const tickets = await show();
    const carbone = await show("Mercury Lounge");
    const tacos = await d.arrive({ amount: -8000, name: "Los Tacos No. 1", bankCategory: "RESTAURANTS", date: "2026-12-26" });
    await oldRemap(tickets, "Spending", d.category("entertainment"));
    // You changed its category, then undid that: putting them back was yours, so they stay.
    const picked = await d.ok({ kind: "setCategory", rowId: tickets, categoryId: d.category("concerts") });
    expect((await d.undo(picked.id)).ok).toBe(true);
    // An older merge wrote Restaurants on Los Tacos.
    await oldRemap(tacos, "Spending", d.category("restaurants"), "mergeCategory");
    // Mercury Lounge's labels moved to the bank's next version of it.
    await oldRemap(carbone, "Spending", d.category("concerts"));
    const next = await bankChanges(carbone);

    await withUser(testDb.db, d.userId, (tx) => backToAsIs(tx, d.userId));
    const state = await d.state();
    expect(state.ledger.labels[tickets]).toMatchObject({ type: "Spending", categoryId: d.category("entertainment") });
    expect(state.ledger.labels[tacos]).toBeUndefined();
    expect(state.ledger.labels[next]).toBeUndefined();
    expect((await viewOf(next)).labels.categoryId).toBe(d.category("concerts"));
    expect((await viewOf(tacos)).labels.categoryId).toBe(d.category("restaurants"));
  });
});
