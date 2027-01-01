import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

import { readTab } from "@/lib/server/labels/read";
import { history } from "@/lib/server/labels/write-path";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";
import { loginsFor } from "./accounts";
import { VENMO_INSTITUTION } from "./kind";
import { type SyncDeps, syncItem } from "./sync";

/**
 * Venmo as Plaid really sends it (Dec 30): a depository / checking account
 * under Plaid's Venmo institution, its rows naming no account. The ledger must
 * know it's Venmo by its institution, as Accounts does, or the Venmo pairing
 * rule never runs and the same money counts twice. Every name and id is made
 * up; the amounts are a real month's shape.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 7).toString("base64"); // a fake test key
const CHECKING = "acct-checking";
const VENMO = "acct-venmo";

// Plaid's amounts: dollars, money out positive.
const chaseRows = () => [
  plaidTxn({ id: "c-groceries", account: CHECKING, amount: 54.2, name: "Whole Foods", date: "2026-12-05", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_GROCERIES" }),
  // Venmo payments funded from the bank: the bank's side of each.
  plaidTxn({ id: "c-82", account: CHECKING, amount: 82, name: "Venmo", date: "2026-12-12", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "c-500", account: CHECKING, amount: 500, name: "Venmo", date: "2026-12-21", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "c-11", account: CHECKING, amount: 11, name: "Venmo", date: "2026-12-28", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  // Venmo's transfers to the bank, arriving.
  plaidTxn({ id: "c-in-243", account: CHECKING, amount: -243.5, name: "Venmo", date: "2026-12-21", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "c-in-708", account: CHECKING, amount: -708, name: "Venmo", date: "2026-12-28", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }),
];
const venmoRows = () => [
  // Paid from the bank (the Chase rows above are the same money).
  plaidTxn({ id: "v-82", account: VENMO, amount: 82, name: "Alex Chen", date: "2026-12-11", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "v-500", account: VENMO, amount: 500, name: "Sam Park", date: "2026-12-19", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "v-11-bank", account: VENMO, amount: 11, name: "Jordan Lee", date: "2026-12-27", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  // Transfers to the bank.
  plaidTxn({ id: "v-243", account: VENMO, amount: 243.5, name: "Standard transfer", date: "2026-12-20", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "v-708", account: VENMO, amount: 708, name: "Standard transfer", date: "2026-12-28", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  // Paid from the Venmo balance: no bank row, still your spending. The first $11 is weeks from the bank's $11.
  plaidTxn({ id: "v-88", account: VENMO, amount: 88, name: "Alex Chen", date: "2026-12-03", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "v-20", account: VENMO, amount: 20, name: "Sam Park", date: "2026-12-06", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "v-11-balance", account: VENMO, amount: 11, name: "Jordan Lee", date: "2026-12-11", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "v-23", account: VENMO, amount: 23, name: "Alex Chen", date: "2026-12-15", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
  plaidTxn({ id: "v-69", account: VENMO, amount: 69, name: "Sam Park", date: "2026-12-24", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }),
];

/** What the bank side double-counted (Chase's Venmo-funded payments) and the Venmo transfers to the bank, in cents. */
const DOUBLE_COUNTED = 8200 + 50000 + 1100;
const TRANSFERS_TO_BANK = 24350 + 70800;
const BALANCE_PAID = 8800 + 2000 + 1100 + 2300 + 6900;

describe.skipIf(!serverUrl)("Venmo known by its institution", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let chase: FakeBank;
  let venmo: FakeBank;
  let userId: string;
  let chaseItem: string;
  let venmoItem: string;

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
  });
  afterAll(() => drop?.());

  beforeEach(async () => {
    chase = new FakeBank().account(CHECKING, "TOTAL CHECKING", "0193").add(...chaseRows());
    // Plaid's Venmo account: depository / checking, like a bank's.
    venmo = new FakeBank().account(VENMO, "Venmo", "4442", "depository", "checking").add(...venmoRows());
    venmo.accessToken = "access-sandbox-fake-venmo-0000-0000-0000-000000000000";
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    const login = (bank: FakeBank, institutionId: string, institutionName: string, at: string) =>
      withUser(db, userId, (tx) =>
        tx
          .insert(s.plaidItems)
          .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionId, institutionName, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date(at) })
          .returning({ id: s.plaidItems.id }),
      );
    chaseItem = (await login(chase, "ins_56", "Chase", "2026-12-08T12:00:00-05:00"))[0]!.id;
    venmoItem = (await login(venmo, VENMO_INSTITUTION, "Venmo", "2026-12-30T12:00:00-05:00"))[0]!.id;
  });

  const deps = (bank: FakeBank): SyncDeps => ({ db, plaid: bank, tokenKey: KEY });
  const december = () => readTab(db, userId, { from: "2026-12-01", to: "2026-12-31" });
  const rowOf = async (providerId: string) => {
    const [row] = await withUser(db, userId, (tx) => tx.select({ id: s.transactions.id }).from(s.transactions).where(eq(s.transactions.providerTransactionId, providerId)));
    return row!.id;
  };
  const typeOf = async (providerId: string) => {
    const id = await rowOf(providerId);
    return (await december()).rows.find((r) => r.row.id === id)?.labels.type;
  };

  test("D10 Venmo sent as checking still pairs: its bank-funded payments count once and its transfers to the bank are Transfers", async () => {
    await syncItem(deps(chase), chaseItem);
    const before = (await december()).totals;
    await syncItem(deps(venmo), venmoItem);
    const v = await december();
    const pairs = v.state.pairs;

    // Each bank row is hidden behind exactly its Venmo row: the $11 on Dec 28 with Dec 27's, never the balance-paid one on Dec 11.
    expect(pairs).toEqual({
      [await rowOf("c-82")]: await rowOf("v-82"),
      [await rowOf("c-500")]: await rowOf("v-500"),
      [await rowOf("c-11")]: await rowOf("v-11-bank"),
      [await rowOf("c-in-243")]: await rowOf("v-243"),
      [await rowOf("c-in-708")]: await rowOf("v-708"),
    });
    expect(v.state.ties).toEqual({});
    // Made through the one write path, as the sync, each with history.
    const sameMoney = (await history(db, userId)).filter((e) => e.what === "Same money");
    expect(sameMoney.map((e) => e.who)).toEqual(["sync", "sync", "sync", "sync", "sync"]);

    // The Venmo row (who it went to) counts; the bank's side is a Transfer.
    for (const id of ["v-82", "v-500", "v-11-bank"]) expect(await typeOf(id), id).toBe("Spending");
    for (const id of ["c-82", "c-500", "c-11", "v-243", "v-708", "c-in-243", "c-in-708"]) expect(await typeOf(id), id).toBe("Transfer");
    // Paid from the Venmo balance: still your spending.
    for (const id of ["v-88", "v-20", "v-11-balance", "v-23", "v-69"]) expect(await typeOf(id), id).toBe("Spending");

    // Your spend: Chase's own plus every Venmo payment once; the transfers to the bank aren't spending.
    expect(before.yourSpend).toBe(5420 + DOUBLE_COUNTED);
    expect(v.totals.yourSpend).toBe(5420 + DOUBLE_COUNTED + BALANCE_PAID);
    // The money arriving from Venmo isn't money to sort.
    const left = new Set(v.moneyLeft.map((m) => m.rowId));
    for (const id of ["c-in-243", "c-in-708"]) expect(left.has(await rowOf(id)), id).toBe(false);
    expect(v.totals.income).toBe(before.income);
  });

  test("D10 rows already here before Tab knew it was Venmo pair on the next sync, with nothing new from the bank", async () => {
    // As production was: Venmo's login stored, but read as a plain checking account, so nothing paired.
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: null }).where(eq(s.plaidItems.id, venmoItem)));
    await syncItem(deps(chase), chaseItem);
    await syncItem(deps(venmo), venmoItem);
    const wrong = await december();
    expect(wrong.state.pairs).toEqual({});
    expect(wrong.totals.yourSpend).toBe(5420 + 2 * DOUBLE_COUNTED + TRANSFERS_TO_BANK + BALANCE_PAID);
    for (const id of ["c-in-243", "c-in-708"]) expect(new Set(wrong.moneyLeft.map((m) => m.rowId)).has(await rowOf(id)), id).toBe(true);

    // Tab now knows the login is Venmo (its institution); the next daily sync of either login, with no new rows, pairs them.
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: VENMO_INSTITUTION }).where(eq(s.plaidItems.id, venmoItem)));
    const run = await syncItem(deps(chase), chaseItem);
    expect(run).toMatchObject({ status: "ok", paired: 5 });
    const right = await december();
    expect(right.totals.yourSpend).toBe(wrong.totals.yourSpend - DOUBLE_COUNTED - TRANSFERS_TO_BANK);
    for (const id of ["c-in-243", "c-in-708"]) expect(new Set(right.moneyLeft.map((m) => m.rowId)).has(await rowOf(id)), id).toBe(false);
    // Running again changes nothing.
    expect(await syncItem(deps(venmo), venmoItem)).toMatchObject({ status: "ok", paired: 0 });
  });

  test("D10 D9 a Venmo row is never a card payment's checking side, and a card pair made while Venmo read as checking comes apart", async () => {
    // A card on the bank's login, paid the same day a Venmo row's words happen to say autopay.
    chase.account("acct-card", "CREDIT CARD", "4821", "credit", "credit card");
    chase.add(plaidTxn({ id: "c-card-thanks", account: "acct-card", amount: -300, name: "Payment Thank You-Mobile", date: "2026-12-16", category: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" }));
    venmo.add(plaidTxn({ id: "v-autopay", account: VENMO, amount: 300, name: "Autopay", date: "2026-12-16", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
    // As production was: Venmo read as checking, so the card rule took the Venmo row as the money that paid the card.
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: null }).where(eq(s.plaidItems.id, venmoItem)));
    await syncItem(deps(chase), chaseItem);
    await syncItem(deps(venmo), venmoItem);
    expect((await december()).state.pairs[await rowOf("v-autopay")]).toBe(await rowOf("c-card-thanks"));

    // Known as Venmo, the next sync takes that pair apart through the write path (as the sync, with history) and never makes it again.
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: VENMO_INSTITUTION }).where(eq(s.plaidItems.id, venmoItem)));
    await syncItem(deps(chase), chaseItem);
    const v = await december();
    expect(v.state.pairs[await rowOf("v-autopay")]).toBeUndefined();
    expect(v.state.ties[await rowOf("v-autopay")]).toBeUndefined();
    expect(await typeOf("v-autopay")).toBe("Spending");
    expect((await history(db, userId)).filter((e) => e.what === "Unpaired").map((e) => e.who)).toEqual(["sync"]);
    // The Venmo pairs still land.
    expect(Object.keys(v.state.pairs)).toHaveLength(5);
  });

  test("D10 Accounts and the ledger agree on which account is Venmo", async () => {
    await syncItem(deps(chase), chaseItem);
    await syncItem(deps(venmo), venmoItem);
    const shown = (await loginsFor(db, userId)).flatMap((l) => l.accounts);
    const ledger = (await december()).state.accounts;
    expect(shown.map((a) => [a.name, a.kind])).toEqual([
      ["TOTAL CHECKING", "checking"],
      ["Venmo", "venmo"],
    ]);
    expect(ledger.map((a) => [a.name, a.kind])).toEqual([
      ["TOTAL CHECKING", "checking"],
      ["Venmo", "venmo"],
    ]);
  });
});
