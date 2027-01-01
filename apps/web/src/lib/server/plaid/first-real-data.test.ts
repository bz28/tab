import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

import { ME, type RowType } from "@tab/ledger";

import { addDefaultCategories } from "@/lib/server/labels/defaults";
import { writeOldRemap } from "@/lib/server/labels/test-helpers";
import { readTab } from "@/lib/server/labels/read";
import { change, history, undo } from "@/lib/server/labels/write-path";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";
import { loginsFor } from "./accounts";
import { syncNow } from "./items";
import { freshness } from "./status";
import { type SyncDeps, syncItem } from "./sync";

/**
 * The first real data (Dec 29): a month shaped like a real Chase login, with
 * Plaid's finer categories, card payments, Zelles to people, a car loan and a
 * move to savings. Every name, amount and id is made up.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 7).toString("base64"); // a fake test key
const CARD = "acct-card";
const CHECKING = "acct-checking";

// Plaid's amounts: dollars, money out positive.
const month = () => [
  // Before Tab (your start date is Dec 1: a week before you connect on Dec 8).
  plaidTxn({ id: "nov-dinner", account: CARD, amount: 120, name: "Via Carota", date: "2026-11-20", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_RESTAURANT" }),
  // A card payment the same day as two Zelles to people and a payment to a card Tab doesn't have: none of them is this card's.
  plaidTxn({ id: "nov-thanks", account: CARD, amount: -300, name: "Payment Thank You-Mobile", date: "2026-11-10", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  plaidTxn({ id: "nov-zelle-a", account: CHECKING, amount: 300, name: "Zelle payment to ALEX CHEN JPM99b7f2k1", date: "2026-11-10", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "nov-zelle-s", account: CHECKING, amount: 300, name: "Zelle payment to SAM PARK JPM99c4m8q2", date: "2026-11-10", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "nov-other-card", account: CHECKING, amount: 300, name: "Payment to Chase card ending in 8811 11/10", date: "2026-11-10", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  // A real tie before Tab: one card payment, two checking rows that could each be it.
  plaidTxn({ id: "nov-thanks-2", account: CARD, amount: -250, name: "Payment Thank You-Mobile", date: "2026-11-12", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  plaidTxn({ id: "nov-pay-a", account: CHECKING, amount: 250, name: "Payment to Chase card ending in 4821 11/11", date: "2026-11-11", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  plaidTxn({ id: "nov-pay-b", account: CHECKING, amount: 250, name: "Payment to Chase card ending in 4821 11/12", date: "2026-11-12", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  // Your start week and after.
  plaidTxn({ id: "coffee", account: CARD, amount: 6.45, name: "Starbucks", date: "2026-12-02", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_COFFEE", logo: "https://plaid-merchant-logos.example/starbucks.png" }),
  plaidTxn({ id: "ride", account: CARD, amount: 23.1, name: "Uber", date: "2026-12-03", category: "TRANSPORTATION", detailed: "TRANSPORTATION_TAXIS_AND_RIDE_SHARES" }),
  plaidTxn({ id: "groceries", account: CARD, amount: 86.4, name: "Whole Foods", date: "2026-12-04", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_GROCERIES" }),
  plaidTxn({ id: "movie", account: CARD, amount: 30, name: "AMC", date: "2026-12-05", category: "ENTERTAINMENT", detailed: "ENTERTAINMENT_TV_AND_MOVIES" }),
  plaidTxn({ id: "pay-card", account: CHECKING, amount: 500, name: "Payment to Chase card ending in 4821 12/09", date: "2026-12-09", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  plaidTxn({ id: "card-thanks", account: CARD, amount: -500, name: "Payment Thank You-Mobile", date: "2026-12-09", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }),
  plaidTxn({ id: "car", account: CHECKING, amount: 412, name: "TOYOTA FINANCIAL", date: "2026-12-10", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CAR_PAYMENT" }),
  plaidTxn({ id: "zelle-jordan", account: CHECKING, amount: 40, name: "Zelle payment to JORDAN LEE JPM99d1x5r7", date: "2026-12-11", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "zelle-alex-in", account: CHECKING, amount: -60, name: "Zelle payment from ALEX CHEN", date: "2026-12-12", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "savings", account: CHECKING, amount: 200, name: "Online Transfer to SAV ...1234", date: "2026-12-13", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_SAVINGS" }),
  plaidTxn({ id: "gas", account: CARD, amount: 45, name: "Shell", date: "2026-12-14", category: "TRANSPORTATION", detailed: "TRANSPORTATION_GAS" }),
  // Plaid's newer categories can name a finer one Tab has no mapping for: it lands in its main category.
  plaidTxn({ id: "bakery", account: CARD, amount: 12, name: "Levain Bakery", date: "2026-12-15", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_OTHER_FOOD_AND_DRINK" }),
];

describe.skipIf(!serverUrl)("first real data", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let bank: FakeBank;
  let deps: SyncDeps;
  let userId: string;
  let itemId: string;

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
  });
  afterAll(() => drop?.());

  beforeEach(async () => {
    bank = new FakeBank().account(CARD, "CREDIT CARD", "4821", "credit", "credit card").account(CHECKING, "TOTAL CHECKING", "0193");
    deps = { db, plaid: bank, tokenKey: KEY };
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    const [item] = await withUser(db, userId, (tx) =>
      tx
        .insert(s.plaidItems)
        .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionName: "Chase", accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-12-08T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id }),
    );
    itemId = item!.id;
  });

  const sync = () => syncItem(deps, itemId);
  const view = () => readTab(db, userId);
  const byName = async (name: string) => (await view()).rows.find((r) => r.row.name === name)!;
  const categoryName = async (name: string) => {
    const v = await view();
    const row = v.rows.find((r) => r.row.name === name)!;
    return v.state.categories.find((c) => c.id === row.labels.categoryId)?.name ?? null;
  };
  const typeOf = async (name: string): Promise<RowType> => (await byName(name)).labels.type;
  const ok = async (c: unknown) => {
    const result = await change(db, userId, "user", c);
    if (!result.ok) throw new Error(result.error);
    return result;
  };

  describe("L3 default categories", () => {
    test("L3 the first sync gives you Tab's categories, nested, and the bank's land in them (finer words where they split better)", async () => {
      bank.add(...month());
      await sync();
      const v = await view();
      const names = v.state.categories.map((c) => c.name);
      expect(names).toEqual(expect.arrayContaining(["Food & drink", "Restaurants", "Groceries", "Coffee", "Bars", "Transport", "Rides", "Gas", "Transit", "Parking", "Shopping", "Entertainment", "Travel", "Bills & utilities", "Loan payments", "Health", "Personal care", "Fees", "Income", "Gifts"]));
      // In the order Tab lists them, every time.
      expect(v.state.categories.filter((c) => !c.parentId).map((c) => c.name).slice(0, 4)).toEqual(["Food & drink", "Transport", "Shopping", "Entertainment"]);
      expect(v.state.categories.filter((c) => c.parentId === v.state.categories[0]?.id).map((c) => c.name)).toEqual(["Restaurants", "Groceries", "Coffee", "Bars"]);
      const parentOf = (name: string) => v.state.categories.find((c) => c.id === v.state.categories.find((x) => x.name === name)?.parentId)?.name;
      expect(parentOf("Coffee")).toBe("Food & drink");
      expect(parentOf("Rides")).toBe("Transport");
      expect(parentOf("Loan payments")).toBe("Bills & utilities");
      expect(await categoryName("Starbucks")).toBe("Coffee");
      expect(await categoryName("Uber")).toBe("Rides");
      expect(await categoryName("Whole Foods")).toBe("Groceries");
      expect(await categoryName("AMC")).toBe("Entertainment");
      expect(await categoryName("Shell")).toBe("Gas");
      expect(await categoryName("Via Carota")).toBe("Restaurants");
      expect(await categoryName("TOYOTA FINANCIAL")).toBe("Loan payments");
      expect(await categoryName("Levain Bakery")).toBe("Food & drink");
      // A transfer to a person is yours to file.
      expect(await categoryName("Zelle payment to JORDAN LEE JPM99d1x5r7")).toBeNull();
      // Untouched rows take it from the map: nothing was written on them.
      expect((await byName("Starbucks")).asIs).toBe(true);
    });

    test("L3 it goes through the write path once, as the sync, and undoes like any change", async () => {
      await addDefaultCategories(db, userId);
      await addDefaultCategories(db, userId);
      bank.add(...month());
      await sync();
      const entries = (await history(db, userId)).filter((e) => e.what === "Starting categories");
      expect(entries).toHaveLength(1);
      expect(entries[0]?.who).toBe("sync");
      const undone = await undo(db, userId, "user", entries[0]!.id);
      expect(undone.ok).toBe(true);
      expect((await view()).state.categories).toEqual([]);
      expect(await categoryName("Starbucks")).toBeNull();
      // Undone stays undone: the next sync doesn't bring them back.
      bank.add(plaidTxn({ id: "coffee-2", account: CARD, amount: 5, name: "Blue Bottle", date: "2026-12-16", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_COFFEE" }));
      await sync();
      expect((await view()).state.categories).toEqual([]);
    });

    test("L3 never over anything of yours: your mapping, your label, your category by that name, one you archived", async () => {
      bank.add(...month());
      // Before Tab's set exists: your own Coffee (archived), your own Eating out for all food, and a label on Uber.
      await withUser(db, userId, (tx) => tx.insert(s.labelEvents).values({ userId, actor: "sync", entity: "addDefaultCategories", entityId: crypto.randomUUID(), what: "held back for this test" }));
      await sync();
      const mine = async (name: string) => {
        await ok({ kind: "createCategory", name, parentId: null, color: "blue" });
        return (await view()).state.categories.find((c) => c.name === name)!.id;
      };
      const eatingOut = await mine("Eating out");
      const coffee = await mine("Coffee");
      await ok({ kind: "archiveCategory", id: coffee, archived: true });
      const travel = await mine("Trips");
      await ok({ kind: "mapBankCategory", name: "FOOD_AND_DRINK", categoryId: eatingOut });
      const uber = (await byName("Uber")).row.id;
      await ok({ kind: "setCategory", rowId: uber, categoryId: travel });
      // Now Tab's set arrives.
      await db.delete(s.labelEvents).where(and(eq(s.labelEvents.userId, userId), eq(s.labelEvents.entity, "addDefaultCategories"))); // the owner, as only a test may
      await addDefaultCategories(db, userId);
      const v = await view();
      // Rows here when you mapped food keep what they had (no category); Tab's set doesn't move them.
      expect(await categoryName("Starbucks")).toBeNull();
      expect(await categoryName("Whole Foods")).toBeNull();
      // Your main-category mapping keeps every finer one under it: new coffee and groceries land in Eating out.
      expect(v.state.bankMap["FOOD_AND_DRINK_COFFEE"]).toBeUndefined();
      expect(v.state.bankMap["FOOD_AND_DRINK_GROCERIES"]).toBeUndefined();
      bank.add(plaidTxn({ id: "coffee-2", account: CARD, amount: 5, name: "Blue Bottle", date: "2026-12-16", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_COFFEE" }));
      await sync();
      expect(await categoryName("Blue Bottle")).toBe("Eating out");
      expect(await categoryName("Uber")).toBe("Trips");
      // Your Coffee is used, not doubled, and stays archived with nothing new in it.
      expect(v.state.categories.filter((c) => c.name.toLowerCase() === "coffee")).toHaveLength(1);
      expect(v.state.categories.find((c) => c.name === "Coffee")?.archived).toBe(true);
      // Rides were mapped (Uber's row keeps your label regardless).
      expect(v.state.bankMap["TRANSPORTATION_TAXIS_AND_RIDE_SHARES"]).toBe(v.state.categories.find((c) => c.name === "Rides")?.id);
    });

    test("L3 a remap you make later still moves only new rows (rows already here keep theirs)", async () => {
      bank.add(...month());
      await sync();
      const v = await view();
      const restaurants = v.state.categories.find((c) => c.name === "Restaurants")!.id;
      await ok({ kind: "mapBankCategory", name: "FOOD_AND_DRINK_COFFEE", categoryId: restaurants });
      expect(await categoryName("Starbucks")).toBe("Coffee");
      bank.add(plaidTxn({ id: "coffee-2", account: CARD, amount: 5, name: "Blue Bottle", date: "2026-12-16", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_COFFEE" }));
      await sync();
      expect(await categoryName("Blue Bottle")).toBe("Restaurants");
    });
  });

  describe("L4 money that isn't spending", () => {
    test("L4 mapping the bank's card payments to a category keeps them out of To review", async () => {
      bank.add(...month(), plaidTxn({ id: "pay-other", account: CHECKING, amount: 75, name: "Payment to Chase card ending in 8811 12/16", date: "2026-12-16", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
      await sync();
      const pay = (await byName("Payment to Chase card ending in 8811 12/16")).row.id;
      expect((await view()).toReview).not.toContain(pay);
      const bills = (await view()).state.categories.find((c) => c.name === "Bills & utilities")!.id;
      await ok({ kind: "mapBankCategory", name: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", categoryId: bills });
      // The remap keeps it where it landed without labels of yours: it's still as is, a Transfer by the bank's words (P43).
      expect((await byName("Payment to Chase card ending in 8811 12/16")).asIs).toBe(true);
      expect(await typeOf("Payment to Chase card ending in 8811 12/16")).toBe("Transfer");
      expect((await view()).toReview).not.toContain(pay);
    });

    test("P47 the next sync puts a card payment an older remap froze as Spending back to a Transfer, in the same category", async () => {
      bank.add(...month());
      await sync();
      const pay = (await byName("Payment to Chase card ending in 8811 11/10")).row.id;
      const bills = (await view()).state.categories.find((c) => c.name === "Bills & utilities")!.id;
      await writeOldRemap(db, userId, pay, "Spending", bills);
      expect(await typeOf("Payment to Chase card ending in 8811 11/10")).toBe("Spending");
      await sync();
      const after = await byName("Payment to Chase card ending in 8811 11/10");
      expect(after.asIs).toBe(true);
      expect(after.labels).toMatchObject({ type: "Transfer", categoryId: bills });
    });

    test("L4 card payments and a move to savings are Transfers; Zelles to people and the car loan stay as they are", async () => {
      bank.add(...month());
      await sync();
      expect(await typeOf("Online Transfer to SAV ...1234")).toBe("Transfer");
      expect(await typeOf("Payment to Chase card ending in 8811 11/10")).toBe("Transfer");
      expect(await typeOf("TOYOTA FINANCIAL")).toBe("Spending");
      expect(await typeOf("Zelle payment to JORDAN LEE JPM99d1x5r7")).toBe("Spending");
      expect(await typeOf("Zelle payment from ALEX CHEN")).toBe("Payback");
      // Never over your own label.
      const savings = (await byName("Online Transfer to SAV ...1234")).row.id;
      await ok({ kind: "setType", rowId: savings, type: "Spending" });
      bank.add(plaidTxn({ id: "late", account: CARD, amount: 3, name: "Late row", date: "2026-12-16" }));
      await sync();
      expect(await typeOf("Online Transfer to SAV ...1234")).toBe("Spending");
    });

    test("L4 a card payment you unpair counts as what the bank says it is: still a Transfer, not spend", async () => {
      bank.add(...month());
      await sync();
      const pay = (await byName("Payment to Chase card ending in 4821 12/09")).row.id;
      expect((await view()).state.pairs[pay]).toBeDefined();
      const before = (await view()).totals.yourSpend;
      await ok({ kind: "unpair", hiddenRowId: pay });
      expect(await typeOf("Payment to Chase card ending in 4821 12/09")).toBe("Transfer");
      expect((await view()).totals.yourSpend).toBe(before);
    });
  });

  describe("D9 pairs an older rule made", () => {
    test("D9 a Zelle the old card rule paired with a card payment comes apart at the next sync, with history; a real card payment stays paired", async () => {
      bank.add(...month());
      await sync();
      const zelle = (await byName("Zelle payment to JORDAN LEE JPM99d1x5r7")).row.id;
      // As the old rule would have (its words said "payment"): paired by Tab, a $40 card payment the same day.
      bank.add(plaidTxn({ id: "card-40", account: CARD, amount: -40, name: "Payment Thank You-Mobile", date: "2026-12-11", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
      await sync();
      const card40 = (await view()).rows.find((r) => r.row.amount === 4000 && r.row.name === "Payment Thank You-Mobile")!.row.id;
      const made = await change(db, userId, "sync", { kind: "pairTransfer", hiddenRowId: zelle, countedRowId: card40 });
      expect(made.ok).toBe(true);
      expect(await typeOf("Zelle payment to JORDAN LEE JPM99d1x5r7")).toBe("Transfer");
      await sync();
      const v = await view();
      expect(v.state.pairs[zelle]).toBeUndefined();
      expect(await typeOf("Zelle payment to JORDAN LEE JPM99d1x5r7")).toBe("Spending");
      expect((await history(db, userId)).some((e) => e.who === "sync" && e.what === "Unpaired" && e.rows.includes(zelle))).toBe(true);
      // The real one stays.
      expect(v.state.pairs[(await byName("Payment to Chase card ending in 4821 12/09")).row.id]).toBeDefined();
    });
  });

  describe("D9 a pair you picked", () => {
    test("D9 a card payment pair you made stays paired after the bank sends a new version of the row, and syncs after", async () => {
      bank.add(...month());
      await sync();
      bank.add(plaidTxn({ id: "card-40", account: CARD, amount: -40, name: "Payment Thank You-Mobile", date: "2026-12-11", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
      await sync();
      const zelle = (await byName("Zelle payment to JORDAN LEE JPM99d1x5r7")).row.id;
      const card40 = (await view()).rows.find((r) => r.row.amount === 4000 && r.row.name === "Payment Thank You-Mobile")!.row.id;
      await ok({ kind: "pairTransfer", hiddenRowId: zelle, countedRowId: card40 });
      // The bank edits the Zelle (a new version), then two more syncs.
      bank.modify(plaidTxn({ id: "zelle-jordan", account: CHECKING, amount: 40, name: "Zelle payment to JORDAN LEE JPM99d1x5r7", date: "2026-12-11", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", logo: "https://logos.example/zelle.png" }));
      await sync();
      await sync();
      const now = (await byName("Zelle payment to JORDAN LEE JPM99d1x5r7")).row.id;
      expect(now).not.toBe(zelle);
      expect((await view()).state.pairs[now]).toBe(card40);
      expect((await history(db, userId)).some((e) => e.who === "sync" && e.what === "Unpaired")).toBe(false);
    });
  });

  describe("D9 a pair you made, when the bank sends new versions of both its rows at once", () => {
    test("D9 E7 a card payment pair you made keeps being yours when both rows get new versions in one sync", async () => {
      bank.add(...month());
      bank.add(plaidTxn({ id: "card-40", account: CARD, amount: -40, name: "Payment Thank You-Mobile", date: "2026-12-11", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
      await sync();
      const zelle = (await byName("Zelle payment to JORDAN LEE JPM99d1x5r7")).row.id;
      const card40 = (await view()).rows.find((r) => r.row.amount === 4000 && r.row.name === "Payment Thank You-Mobile")!.row.id;
      await ok({ kind: "pairTransfer", hiddenRowId: zelle, countedRowId: card40 });
      // The bank edits both rows; one sync brings both new versions.
      bank.modify(
        plaidTxn({ id: "zelle-jordan", account: CHECKING, amount: 40, name: "Zelle payment to JORDAN LEE JPM99d1x5r7", date: "2026-12-11", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", logo: "https://logos.example/zelle.png" }),
        plaidTxn({ id: "card-40", account: CARD, amount: -40, name: "Payment Thank You-Mobile", date: "2026-12-11", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", logo: "https://logos.example/chase.png" }),
      );
      expect(await sync()).toMatchObject({ modified: 2, carried: 2 });
      await sync();
      const [now, nowCard] = [(await byName("Zelle payment to JORDAN LEE JPM99d1x5r7")).row.id, (await view()).rows.find((r) => r.row.amount === 4000 && r.row.name === "Payment Thank You-Mobile")!.row.id];
      expect([now, nowCard]).not.toContain(zelle);
      expect(nowCard).not.toBe(card40);
      expect((await view()).state.pairs[now]).toBe(nowCard);
      const stored = await withUser(db, userId, (tx) => tx.select({ pairedBy: s.transferPairs.pairedBy }).from(s.transferPairs).where(eq(s.transferPairs.hiddenTransactionId, now)));
      expect(stored).toEqual([{ pairedBy: "user" }]);
      expect((await history(db, userId)).some((e) => e.who === "sync" && e.what === "Unpaired")).toBe(false);
    });
  });

  describe("L5 Home on the real shape", () => {
    test("L5 Home's numbers, To review and transfers: each dollar counted once, card payments and savings out of spend", async () => {
      bank.add(...month());
      await sync();
      const december = await readTab(db, userId, { from: "2026-12-01", to: "2026-12-31" });
      // Starbucks 6.45 + Uber 23.10 + Whole Foods 86.40 + AMC 30 + Toyota 412 + Zelle to Jordan 40 + Shell 45 + bakery 12.
      expect(december.totals.yourSpend).toBe(645 + 2310 + 8640 + 3000 + 41200 + 4000 + 4500 + 1200);
      expect(december.totals.totalPaid).toBe(december.totals.yourSpend);
      expect(december.totals.income).toBe(0);
      const byCategory = (name: string) => december.totals.yourSpendByCategory[december.state.categories.find((c) => c.name === name)!.id];
      expect(byCategory("Loan payments")).toBe(41200);
      expect(byCategory("Coffee")).toBe(645);
      // The $500 card payment paired: both sides are Transfers, neither in To review.
      const pay = (await byName("Payment to Chase card ending in 4821 12/09")).row.id;
      const thanks = december.rows.find((r) => r.row.name === "Payment Thank You-Mobile" && r.row.postedDate === "2026-12-09")!;
      expect(december.state.pairs[pay]).toBe(thanks.row.id);
      // To review: every row from Dec 1 on, less the paired card payment and the move to savings.
      const names = december.toReview.map((id) => december.rows.find((r) => r.row.id === id)!.row.name).sort();
      expect(names).toEqual(["AMC", "Levain Bakery", "Shell", "Starbucks", "TOYOTA FINANCIAL", "Uber", "Whole Foods", "Zelle payment from ALEX CHEN", "Zelle payment to JORDAN LEE JPM99d1x5r7"].sort());
      expect((await byName("Starbucks")).row.logoUrl).toBe("https://plaid-merchant-logos.example/starbucks.png");
    });
  });

  describe("G10 before Tab, ties included", () => {
    test("D9 on real-shaped rows, the Zelles and the other card's payment are never offered as the card's payment", async () => {
      bank.add(...month());
      await sync();
      const v = await view();
      const nov10 = v.rows.find((r) => r.row.name === "Payment Thank You-Mobile" && r.row.postedDate === "2026-11-10")!;
      expect(nov10.tie).toBeNull();
      expect(nov10.pairedWith).toBeNull();
    });

    test("G10 a tie on rows from before Tab stays on its row and never shows in To review", async () => {
      bank.add(...month());
      await sync();
      const v = await view();
      const tied = v.rows.find((r) => r.row.name === "Payment Thank You-Mobile" && r.row.postedDate === "2026-11-12")!;
      expect(tied.row.beforeTab).toBe(true);
      expect(tied.tie).toHaveLength(2);
      expect(v.ties[tied.row.id]).toBeUndefined();
      expect(Object.keys(v.ties)).toEqual([]);
      expect(v.toReview).not.toContain(tied.row.id);
    });
  });

  describe("G14 your start date", () => {
    test("G14 Tab starts a week before you connect: that week goes through To review, the rows before it as the bank labeled them", async () => {
      bank.add(...month());
      await sync();
      const v = await view();
      expect(v.state.startDate).toBe("2026-12-01");
      expect((await byName("Starbucks")).row.beforeTab).toBe(false);
      expect(v.toReview).toContain((await byName("Starbucks")).row.id);
      expect((await byName("Via Carota")).row.beforeTab).toBe(true);
      expect(v.toReview).not.toContain((await byName("Via Carota")).row.id);
    });

    test("G14 for someone who connected before the rule: their rows move to it on the next read, and what they labeled stays", async () => {
      bank.add(...month());
      await sync();
      const coffee = (await byName("Starbucks")).row.id;
      await ok({ kind: "splitEven", rowId: coffee, people: [ME] });
      const v = await view();
      expect(v.rows.find((r) => r.row.id === coffee)?.reviewed).toBe(true);
      expect(v.toReview).not.toContain(coffee);
    });
  });

  describe("L2 sync status", () => {
    test("L2 Plaid's history not ready yet is a normal state: pulling, then the last weeks, then up to date", async () => {
      bank.updateStatus = "NOT_READY";
      expect(await sync()).toMatchObject({ status: "ok", added: 0 });
      let logins = await loginsFor(db, userId);
      expect(logins).toMatchObject([{ bank: "Chase", status: { kind: "pulling" }, accounts: [{ payments: 0 }, { payments: 0 }] }]);
      expect((await freshness(db, userId)).pulling).toEqual([{ institution: "Chase", rows: 0 }]);

      bank.updateStatus = "INITIAL_UPDATE_COMPLETE";
      bank.add(...month().filter((t) => t.date >= "2026-12-01"));
      await sync();
      expect((await freshness(db, userId)).pulling).toEqual([{ institution: "Chase", rows: 12 }]);

      bank.updateStatus = "HISTORICAL_UPDATE_COMPLETE";
      bank.add(...month().filter((t) => t.date < "2026-12-01"));
      await sync();
      logins = await loginsFor(db, userId);
      expect(logins.map((l) => [l.bank, l.status, l.accounts.map((a) => [a.name, a.payments])])).toEqual([
        ["Chase", { kind: "ok", upToDate: true }, [["CREDIT CARD", 10], ["TOTAL CHECKING", 10]]],
      ]);
      expect((await freshness(db, userId)).pulling).toEqual([]);
    });

    test("L2 a sync that fails says so on Accounts, and Retry (yours only) syncs again and clears it", async () => {
      bank.add(...month().slice(0, 3));
      await sync();
      bank.add(...month().slice(3));
      bank.failNext("INTERNAL_SERVER_ERROR");
      await expect(sync()).rejects.toThrow();
      expect((await loginsFor(db, userId))[0]?.status).toMatchObject({ kind: "failed", retrying: true, why: "Plaid had a problem on its side. Tab tries again on its own." });
      const [other] = await db.insert(s.users).values({ name: "Other", email: `other-${crypto.randomUUID()}@example.com` }).returning();
      expect(await syncNow(deps, other!.id, itemId)).toBeNull();
      expect(await syncNow(deps, userId, itemId)).toEqual({ status: "ok", added: 17 });
      expect((await loginsFor(db, userId))[0]?.status).toEqual({ kind: "ok", upToDate: true });
      expect((await view()).rows.length).toBeGreaterThan(0);
    });

    test("M8 Sync now pulls what Plaid has right away, once a minute per login: a second ask waits, two at once start one sync", async () => {
      const t0 = new Date("2026-12-30T12:00:00Z");
      bank.add(...month().slice(0, 3));
      expect(await syncNow(deps, userId, itemId, t0)).toEqual({ status: "ok", added: 3 });
      bank.add(...month().slice(3, 5));
      // 20 seconds later: nothing is asked of Plaid; it says how long to wait.
      const calls = bank.cursorsAsked.length;
      expect(await syncNow(deps, userId, itemId, new Date(t0.getTime() + 20_000))).toEqual({ status: "wait", seconds: 40 });
      expect(bank.cursorsAsked.length).toBe(calls);
      // A minute on, it goes through and brings the new rows.
      const t1 = new Date(t0.getTime() + 60_000);
      expect(await syncNow(deps, userId, itemId, t1)).toEqual({ status: "ok", added: 2 });
      // Two taps at the same moment: one sync, the other waits.
      const t2 = new Date(t1.getTime() + 60_000);
      const both = await Promise.all([syncNow(deps, userId, itemId, t2), syncNow(deps, userId, itemId, t2)]);
      expect(both.map((r) => r?.status).sort()).toEqual(["ok", "wait"]);
      // Someone else's ask for your login is "not here", and claims nothing.
      const [other] = await db.insert(s.users).values({ name: "Other", email: `other-${crypto.randomUUID()}@example.com` }).returning();
      expect(await syncNow(deps, other!.id, itemId, new Date(t2.getTime() + 120_000))).toBeNull();
      expect(await syncNow(deps, userId, itemId, new Date(t2.getTime() + 120_000))).toMatchObject({ status: "ok" });
    });

    test("L2 a sync that fails after Plaid answered (saving failed) says so too", async () => {
      bank.add(...month().slice(0, 3));
      await sync();
      bank.add(plaidTxn({ id: "stray", account: "acct-not-listed", amount: 5, name: "Stray", date: "2026-12-16" }));
      await expect(sync()).rejects.toThrow();
      expect((await loginsFor(db, userId))[0]?.status).toMatchObject({ kind: "failed", retrying: true, why: "Tab couldn't save what came in. It tries again on its own." });
    });

    test("L1 the stamp moves when rows arrive and when you change something, and not otherwise", async () => {
      const first = (await freshness(db, userId)).stamp;
      expect((await freshness(db, userId)).stamp).toBe(first);
      bank.add(...month());
      await sync();
      const synced = (await freshness(db, userId)).stamp;
      expect(synced).not.toBe(first);
      await ok({ kind: "review", rowId: (await byName("Shell")).row.id });
      expect((await freshness(db, userId)).stamp).not.toBe(synced);
      // Another user's stamp says nothing about yours.
      const [other] = await db.insert(s.users).values({ name: "Other", email: `other-${crypto.randomUUID()}@example.com` }).returning();
      expect((await freshness(db, other!.id)).pulling).toEqual([]);
    });

    test("T1 the stamp moves when the day turns in New York, so every screen's today (and this year) moves with it", async () => {
      const stamp = async (now: Date) => (await freshness(db, userId, now)).stamp;
      const evening = await stamp(new Date("2026-12-31T21:00:00-05:00"));
      expect(await stamp(new Date("2026-12-31T23:59:00-05:00"))).toBe(evening);
      // 00:05 in New York is a new day (and a new year), whatever zone the server runs in.
      expect(await stamp(new Date("2027-01-01T00:05:00-05:00"))).not.toBe(evening);
    });
  });
});
