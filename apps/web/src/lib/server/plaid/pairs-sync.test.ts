import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, effectiveLabels, NEW_YORK, totals } from "@tab/ledger";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

import { readTab } from "@/lib/server/labels/read";
import { change, history, runPairing } from "@/lib/server/labels/write-path";
import { VENMO_INSTITUTION } from "@/lib/server/plaid/kind";
import { type SyncDeps, syncItem } from "@/lib/server/plaid/sync";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

/**
 * Pairs through the real sync (the fake Plaid bank) when the bank moves money
 * between two of your own accounts (D11), drops or re-sends one side of a
 * pair (D12), or shows one side pending (D13). Made-up banks, people and
 * amounts. Named by case ID (docs/test_cases.md).
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 7).toString("base64");
const CHECKING = "acct-checking";
const CARD = "acct-card";
const VENMO = "acct-venmo";
const CITI = "acct-citi";

type Txn = Partial<Parameters<typeof plaidTxn>[0]>;

describe.skipIf(!serverUrl)("pairs across sync changes", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let chase: FakeBank;
  let venmo: FakeBank;
  let citi: FakeBank;
  let userId: string;
  let chaseItem: string;
  let venmoItem: string;
  let citiItem: string;

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
  });
  afterAll(() => drop?.());

  beforeEach(async () => {
    chase = new FakeBank().account(CHECKING, "TOTAL CHECKING", "0193").account(CARD, "SAPPHIRE", "4821", "credit", "credit card");
    venmo = new FakeBank().account(VENMO, "Venmo", "4442", "depository", "checking");
    venmo.accessToken = "access-sandbox-fake-venmo-0000-0000-0000-000000000000";
    citi = new FakeBank().account(CITI, "Citi Checking", "3344");
    citi.accessToken = "access-sandbox-fake-citi-0000-0000-0000-000000000000";
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    const login = async (bank: FakeBank, institutionId: string) => {
      const [item] = await withUser(db, userId, (tx) =>
        tx
          .insert(s.plaidItems)
          .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionId, institutionName: institutionId, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-11-01T12:00:00-05:00") })
          .returning({ id: s.plaidItems.id }),
      );
      return item!.id;
    };
    chaseItem = await login(chase, "ins_56");
    venmoItem = await login(venmo, VENMO_INSTITUTION);
    citiItem = await login(citi, "ins_5");
  });

  const deps = (bank: FakeBank): SyncDeps => ({ db, plaid: bank, tokenKey: KEY });
  const syncChase = async () => expect((await syncItem(deps(chase), chaseItem)).status).toBe("ok");
  const syncVenmo = async () => expect((await syncItem(deps(venmo), venmoItem)).status).toBe("ok");
  const syncCiti = async () => expect((await syncItem(deps(citi), citiItem)).status).toBe("ok");
  const sync = async () => {
    await syncChase();
    await syncVenmo();
  };
  /** December's numbers, after checking the ledger is sound. */
  const tab = async () => {
    const t = await readTab(db, userId, { from: "2026-12-01", to: "2026-12-31" });
    expect(check(t.state.ledger)).toEqual([]);
    return t;
  };
  /** A row's type as the ledger counts it (a hidden row isn't in the list's rows). */
  const typeOf = async (t: Awaited<ReturnType<typeof tab>>, providerId: string) => {
    const id = await idOf(providerId);
    const row = t.state.ledger.rows.find((r) => r.id === id);
    return row && effectiveLabels(t.state.ledger, row).type;
  };
  /** The current version of a provider's row. */
  const idOf = async (providerId: string) => {
    const [row] = await withUser(db, userId, (tx) =>
      tx
        .select({ id: s.transactions.id })
        .from(s.transactions)
        .where(and(eq(s.transactions.providerTransactionId, providerId), isNull(s.transactions.supersededById))),
    );
    return row!.id;
  };

  const chaseVenmo = (extra: Txn = {}) =>
    plaidTxn({ id: "c-82", account: CHECKING, amount: 82, name: "Venmo", date: "2026-12-12", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });
  const venmoPay = (extra: Txn = {}) =>
    plaidTxn({ id: "v-82", account: VENMO, amount: 82, name: 'Alex Chen "dinner"', date: "2026-12-11", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });

  describe("D11 your own money between two of your banks", () => {
    const toCiti = (extra: Txn = {}) =>
      plaidTxn({ id: "out", account: CHECKING, amount: 1000, name: "Online transfer to Citi", date: "2026-12-10", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });
    const fromChase = (extra: Txn = {}) =>
      plaidTxn({ id: "in", account: CITI, amount: -1000, name: "Online transfer from Chase", date: "2026-12-10", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER", ...extra });

    test("D11 $1,000.00 from Chase Checking to Citi Checking counts in nothing: no spend, nothing to link, not in To review", async () => {
      chase.add(toCiti());
      citi.add(fromChase());
      await syncChase();
      await syncCiti();
      await runPairing(db, userId);
      const t = await tab();
      expect(t.state.pairs).toEqual({ [await idOf("out")]: await idOf("in") });
      const dec = totals(t.state.ledger, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK });
      expect(dec.yourSpend).toBe(0);
      expect(dec.totalPaid).toBe(0);
      expect(t.moneyLeft).toEqual([]);
      for (const id of ["out", "in"]) {
        expect(await typeOf(t, id), id).toBe("Transfer");
        expect(t.toReview, id).not.toContain(await idOf(id));
      }
      const made = (await history(db, userId)).filter((e) => e.what === "Same money");
      expect(made.map((e) => e.who)).toEqual(["sync"]);
    });

    test("D11 two $1,000.00 arrivals for one move: a tie you pick, never a guess", async () => {
      chase.add(toCiti());
      citi.add(fromChase(), fromChase({ id: "in-2", name: "Online transfer from Chase 2", date: "2026-12-11" }));
      await syncChase();
      await syncCiti();
      const t = await tab();
      expect(t.state.pairs).toEqual({});
      expect(t.state.ties[await idOf("out")]).toEqual([await idOf("in"), await idOf("in-2")]);
    });

    test("D11 a Zelle out and a Zelle in the bank files as transfers never pair", async () => {
      chase.add(toCiti({ name: "Zelle payment to Alex Chen" }));
      citi.add(fromChase({ name: "Zelle from Sam Park" }));
      await syncChase();
      await syncCiti();
      const t = await tab();
      expect(t.state.pairs).toEqual({});
      expect(t.state.ties).toEqual({});
      expect(t.totals.totalPaid).toBe(100000);
    });
  });

  describe("D12 the bank drops or re-sends one side of a pair", () => {
    test("D12 baseline: a Venmo paid from Chase counts once ($82.00)", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(8200);
      expect(Object.keys(t.state.pairs)).toHaveLength(1);
    });

    test("D12 the Venmo side dropped: the $82.00 that left Chase counts once, and the pair comes apart as sync, with history", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      venmo.remove("v-82");
      await syncVenmo();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(8200);
      expect(t.state.pairs).toEqual({});
      expect(await typeOf(t, "c-82")).toBe("Spending");
      const unpaired = (await history(db, userId)).filter((e) => e.what === "Unpaired");
      expect(unpaired.map((e) => [e.who, e.entityId])).toEqual([["sync", await idOf("c-82")]]);
      // Nothing is left for the next run to do.
      expect(await runPairing(db, userId)).toMatchObject({ paired: [], unpaired: [] });
    });

    test("D12 the Chase side dropped: the Venmo counts once", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      chase.remove("c-82");
      await syncChase();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(8200);
      expect(t.state.pairs).toEqual({});
    });

    test("D12 the Chase side dropped and re-sent under a new id: the Venmo pairs with the new row, $82.00 once", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      chase.remove("c-82").add(chaseVenmo({ id: "c-82b" }));
      await syncChase();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(8200);
      expect(t.state.pairs).toEqual({ [await idOf("c-82b")]: await idOf("v-82") });
    });

    test("D12 the Venmo side dropped and re-sent under a new id: pairs again, $82.00 once", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      venmo.remove("v-82").add(venmoPay({ id: "v-82b" }));
      await syncVenmo();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(8200);
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82b") });
    });

    test("D12 the Venmo side re-sent while a second $82.00 Venmo arrives: the Chase row asks which, never a guess", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      venmo.remove("v-82").add(venmoPay({ id: "v-82b" }), venmoPay({ id: "v-82c", name: 'Sam Park "tix"', date: "2026-12-12" }));
      await syncVenmo();
      const t = await tab();
      expect(t.state.pairs).toEqual({});
      expect(t.state.ties[await idOf("c-82")]).toEqual([await idOf("v-82b"), await idOf("v-82c")]);
    });

    test("D12 a pair you made by hand comes apart too when the bank drops a side", async () => {
      chase.add(chaseVenmo({ name: "Online payment" }));
      venmo.add(venmoPay());
      await sync();
      const made = await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82") });
      expect(made.ok).toBe(true);
      venmo.remove("v-82");
      await syncVenmo();
      const t = await tab();
      expect(t.state.pairs).toEqual({});
      expect(t.totals.totalPaid).toBe(8200);
    });

    test("D12 D7 unpairing by hand keeps two live rows apart; a pair with a dropped side keeps nothing apart", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      const un = await change(db, userId, "user", { kind: "unpair", hiddenRowId: await idOf("c-82") });
      expect(un.ok).toBe(true);
      expect((await tab()).state.apart[await idOf("c-82")]).toEqual([await idOf("v-82")]);
      await runPairing(db, userId);
      expect((await tab()).state.pairs).toEqual({});

      chase.add(chaseVenmo({ id: "c-50", amount: 50 }));
      venmo.add(venmoPay({ id: "v-50", amount: 50 }));
      await sync();
      venmo.remove("v-50");
      await syncVenmo();
      expect((await tab()).state.apart[await idOf("c-50")]).toBeUndefined();
    });
  });

  describe("D13 a pending side pairs when the match is exact", () => {
    test("D13 the Chase side pending, then posted: $82.00 once the whole time, the pair moving to the posted row", async () => {
      chase.add(chaseVenmo({ id: "c-82-p", pending: true }));
      venmo.add(venmoPay());
      await sync();
      const pending = await tab();
      expect(pending.totals.totalPaid).toBe(8200);
      expect(pending.state.pairs).toEqual({ [await idOf("c-82-p")]: await idOf("v-82") });
      expect(pending.toReview).not.toContain(await idOf("c-82-p"));
      chase.remove("c-82-p").add(chaseVenmo({ pendingId: "c-82-p" }));
      await syncChase();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(8200);
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
    });

    test("D13 D12 the pending Chase side dropped without posting: Tab's pair comes apart and the Venmo counts once", async () => {
      chase.add(chaseVenmo({ id: "c-82-p", pending: true }));
      venmo.add(venmoPay());
      await sync();
      chase.remove("c-82-p");
      await syncChase();
      const t = await tab();
      expect(t.state.pairs).toEqual({});
      expect(t.totals.totalPaid).toBe(8200);
    });

    test("D13 D12 the pending Chase side re-sent as a new pending row, then posted naming it: the Venmo pairs with each, $82.00 once", async () => {
      chase.add(chaseVenmo({ id: "c-82-p", pending: true }));
      venmo.add(venmoPay());
      await sync();
      chase.remove("c-82-p").add(chaseVenmo({ id: "c-82-q", pending: true }));
      await syncChase();
      const resent = await tab();
      expect(resent.state.pairs).toEqual({ [await idOf("c-82-q")]: await idOf("v-82") });
      expect(resent.totals.totalPaid).toBe(8200);
      chase.remove("c-82-q").add(chaseVenmo({ name: "VENMO PAYMENT 1023", pendingId: "c-82-q" }));
      await syncChase();
      const t = await tab();
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
      expect(t.totals.totalPaid).toBe(8200);
    });

    test("D13 D12 a pair you made by hand on a pending row the bank drops moves to its posted row a sync later", async () => {
      chase.add(chaseVenmo({ id: "c-82-p", pending: true, name: "Online payment" }));
      venmo.add(venmoPay());
      await sync();
      const made = await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82-p"), countedRowId: await idOf("v-82") });
      expect(made.ok).toBe(true);
      chase.remove("c-82-p");
      await syncChase();
      chase.add(chaseVenmo({ id: "c-82", name: "Online payment", pendingId: "c-82-p" }));
      await syncChase();
      const t = await tab();
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
      expect(t.totals.totalPaid).toBe(8200);
    });

    test("D13 D12 a pair you made by hand whose counted side is the pending row the bank drops moves to its posted row", async () => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true }));
      chase.add(chaseVenmo({ name: "Online payment" }));
      await sync();
      const made = await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82-p") });
      expect(made.ok).toBe(true);
      venmo.remove("v-82-p");
      await syncVenmo();
      expect((await tab()).state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82-p") });
      venmo.add(venmoPay({ id: "v-82", pendingId: "v-82-p" }));
      await syncVenmo();
      const t = await tab();
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
      expect(t.totals.totalPaid).toBe(8200);
    });

    test("D13 D12 the counted side pending and dropped: the pair comes apart keeping nothing apart, and pairs again when it posts", async () => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true }));
      chase.add(chaseVenmo());
      await sync();
      expect((await tab()).state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82-p") });
      venmo.remove("v-82-p");
      await syncVenmo();
      const dropped = await tab();
      expect(dropped.state.pairs).toEqual({});
      expect(dropped.totals.totalPaid).toBe(8200);
      venmo.add(venmoPay({ id: "v-82", pendingId: "v-82-p" }));
      await syncVenmo();
      const t = await tab();
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
      expect(t.totals.totalPaid).toBe(8200);
    });

    test("D13 D12 the pending side dropped, and its posted row arriving a sync later without naming it: paired again", async () => {
      chase.add(chaseVenmo({ id: "c-82-p", pending: true }));
      venmo.add(venmoPay());
      await sync();
      chase.remove("c-82-p");
      await syncChase();
      chase.add(chaseVenmo({ id: "c-82", date: "2026-12-13" }));
      await syncChase();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(8200);
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
    });

    test("D13 a card payment whose checking side is pending: counted nowhere while pending and once posted", async () => {
      const out = (extra: Txn = {}) =>
        plaidTxn({ id: "c-pay", account: CHECKING, amount: 500, name: "CHASE CREDIT CRD AUTOPAY", date: "2026-12-09", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });
      chase.add(out({ id: "c-pay-p", pending: true }), plaidTxn({ id: "card-in", account: CARD, amount: -500, name: "Payment Thank You-Mobile", date: "2026-12-09", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
      await syncChase();
      const pending = await tab();
      expect(pending.totals.totalPaid).toBe(0);
      expect(pending.moneyLeft).toEqual([]);
      chase.remove("c-pay-p").add(out({ pendingId: "c-pay-p" }));
      await syncChase();
      const t = await tab();
      expect(t.totals.totalPaid).toBe(0);
      expect(t.moneyLeft).toEqual([]);
      expect(t.state.pairs).toEqual({ [await idOf("c-pay")]: await idOf("card-in") });
    });
  });
});
