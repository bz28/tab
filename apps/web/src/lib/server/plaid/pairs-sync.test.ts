import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, effectiveLabels, ME, NEW_YORK, totals } from "@tab/ledger";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

import { canUndo, undoHeldBack } from "@/lib/labels/apply";
import { rowVersion } from "@/lib/labels/drafts";
import { confirmDrafts, readDrafts, saveDraft } from "@/lib/server/labels/drafts";
import { readTab } from "@/lib/server/labels/read";
import { change, history, historyWithVersions, onOf, runPairing, undo } from "@/lib/server/labels/write-path";
import { VENMO_INSTITUTION } from "@/lib/server/plaid/kind";
import { pickPending } from "@/lib/server/plaid/questions";
import { type SyncDeps, syncItem } from "@/lib/server/plaid/sync";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

/**
 * Pairs through the real sync (the fake Plaid bank) when the bank moves money
 * between two of your own accounts (D11), drops or re-sends one side of a
 * pair (D12), shows one side pending (D13), or sends a side at a new amount (D14). Made-up banks, people and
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
  /** December's numbers, after checking the ledger is sound; `now`: when it's read (Tab's calendar when none). */
  const tab = async (now?: string) => {
    const t = await readTab(db, userId, { from: "2026-12-01", to: "2026-12-31", ...(now ? { now } : {}) });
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
      // Turned around while it waits (D15), so the Chase row counts.
      const waiting = await tab();
      expect(waiting.state.pairs).toEqual({ [await idOf("v-82-p")]: await idOf("c-82") });
      expect(waiting.totals.totalPaid).toBe(8200);
      venmo.add(venmoPay({ id: "v-82", pendingId: "v-82-p" }));
      await syncVenmo();
      const t = await tab();
      expect(t.state.pairs).toEqual({ [await idOf("v-82")]: await idOf("c-82") });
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

  describe("D15 a pair you made on a pending row the bank drops that never posts", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const later = (days: number) => new Date(Date.now() + days * DAY).toISOString();
    const viewOf = (t: Awaited<ReturnType<typeof tab>>, id: string) => t.rows.find((r) => r.row.id === id);
    /** Alex's $82.00 Venmo paired by hand with Chase's pending "Online payment" (no rule pairs it); then the bank drops the Chase row. */
    const chaseDropped = async () => {
      chase.add(chaseVenmo({ id: "c-82-p", pending: true, name: "Online payment" }));
      venmo.add(venmoPay());
      await sync();
      expect((await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82-p"), countedRowId: await idOf("v-82") })).ok).toBe(true);
      chase.remove("c-82-p");
      await syncChase();
    };
    test("D15 the pair waits a week for the posted row, then the side still here asks: it never went through", async () => {
      await chaseDropped();
      const venmoId = await idOf("v-82");
      const chaseId = await idOf("c-82-p");
      // The week after the drop: the pair waits, and nothing asks.
      const waiting = await tab(later(6));
      expect(waiting.state.pairs).toEqual({ [chaseId]: venmoId });
      expect(waiting.rows.every((r) => r.pairCheck === null)).toBe(true);
      // A week on, still nothing posted: the Venmo (the side still here) asks, in To review.
      const asked = await tab(later(7));
      expect(viewOf(asked, venmoId)?.pairCheck).toMatchObject({ hiddenRowId: chaseId, hidden: -8200, counted: -8200, dropped: { rowId: chaseId } });
      expect(asked.toReview).toContain(venmoId);
      expect(asked.totals.totalPaid).toBe(8200);
      // Asking changes nothing by itself: the sync's pairing run leaves the pair as it is.
      expect(await runPairing(db, userId)).toMatchObject({ paired: [], unpaired: [] });
    });

    test("D15 Keep paired: the question goes, with history and Undo, and the Venmo still counts once", async () => {
      await chaseDropped();
      const venmoId = await idOf("v-82");
      const chaseId = await idOf("c-82-p");
      const keep = { kind: "keepPair" as const, hiddenRowId: chaseId, amounts: { hidden: -8200, counted: -8200 }, askedOn: venmoId };
      const kept = await change(db, userId, "user", keep);
      expect(kept.ok && kept.entry?.what).toBe("Same money");
      const after = await tab(later(8));
      expect(viewOf(after, venmoId)?.pairCheck).toBeNull();
      // Answered, it's only the same money: who the Venmo was for is still asked, as before it was paired.
      expect(after.state.reviewed[venmoId]).toBeUndefined();
      expect(after.state.pairs).toEqual({ [chaseId]: venmoId });
      expect(after.totals.totalPaid).toBe(8200);
      expect(await change(db, userId, "user", keep)).toEqual({ ok: false, error: "You kept these two paired already" });
      expect((await undo(db, userId, "user", kept.ok ? kept.entry?.id : null)).ok).toBe(true);
      expect(viewOf(await tab(later(8)), venmoId)?.pairCheck).toMatchObject({ dropped: { rowId: chaseId } });
    });

    /** Alex's pending Venmo split with you, and the Chase row that funded it hidden behind it; then Venmo drops its row. */
    const splitVenmoDropped = async (chaseExtra: Txn = {}) => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true }));
      chase.add(chaseVenmo({ name: "Online payment", ...chaseExtra }));
      await sync();
      const person = await change(db, userId, "user", { kind: "createPerson", name: "Alex Chen" });
      const alex = person.ok ? (person.entry?.entityId ?? "") : "";
      expect((await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82-p") })).ok).toBe(true);
      expect((await change(db, userId, "user", { kind: "splitEven", rowId: await idOf("v-82-p"), people: [ME, alex] })).ok).toBe(true);
      const before = await tab();
      expect([before.totals.totalPaid, before.totals.yourSpend, before.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
      venmo.remove("v-82-p");
      await syncVenmo();
      return alex;
    };

    test("D15 the counted side dropped: at that sync the side still here counts, with its split, so nothing changes", async () => {
      const alex = await splitVenmoDropped();
      const chaseId = await idOf("c-82");
      const venmoId = await idOf("v-82-p");
      const t = await tab();
      // Turned around by the sync, with history: the dropped Venmo hidden, the Chase row counting as the Venmo did.
      expect(t.state.pairs).toEqual({ [venmoId]: chaseId });
      expect([t.totals.totalPaid, t.totals.yourSpend, t.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
      expect(await typeOf(t, "c-82")).toBe("Spending");
      expect((await history(db, userId)).filter((e) => e.what === "Counts instead" && e.who === "sync")).toHaveLength(1);
      // Running again changes nothing; a week on, the Chase row (the side still here) asks.
      expect(await runPairing(db, userId)).toMatchObject({ paired: [], unpaired: [] });
      expect(viewOf(await tab(later(7)), chaseId)?.pairCheck).toMatchObject({ hiddenRowId: venmoId, dropped: { rowId: venmoId } });
    });

    test("D15 History offers Undo on the sync's carry of a pair's counted side to its posted row, exactly as Undo runs it", async () => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true }));
      chase.add(chaseVenmo({ name: "Online payment" }));
      await sync();
      expect((await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82-p") })).ok).toBe(true);
      venmo.remove("v-82-p").add(venmoPay({ id: "v-82", pendingId: "v-82-p", date: "2026-12-12" }));
      await syncVenmo();
      const e = (await history(db, userId)).find((x) => x.what === "Carried over");
      if (!e) throw new Error("no carry");
      const of = { patches: e.patches, entityId: e.entityId, ...(e.rowId ? { rowId: e.rowId } : {}), madeByTab: e.who !== "user", kind: e.kind };
      const state = (await tab()).state;
      expect([canUndo(state, of), undoHeldBack(state, of)]).toEqual([true, null]);
      expect((await undo(db, userId, "user", e.id)).ok).toBe(true);
    });

    test("D15 undoing the sync's Counts instead is refused, in words: the money never counts nowhere", async () => {
      const alex = await splitVenmoDropped();
      const turned = (await history(db, userId)).find((e) => e.what === "Counts instead");
      expect(await undo(db, userId, "user", turned?.id ?? null)).toEqual({ ok: false, error: "Online payment would count the money nowhere: pick Not the same money to unpair it" });
      const t = await tab();
      expect([t.totals.totalPaid, t.totals.yourSpend, t.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
      expect(t.state.apart).toEqual({});
    });

    test("D15 Keep paired after the counted side dropped: the split stays on the side that counts, with Undo", async () => {
      const alex = await splitVenmoDropped();
      const chaseId = await idOf("c-82");
      const venmoId = await idOf("v-82-p");
      const kept = await change(db, userId, "user", { kind: "keepPair", hiddenRowId: venmoId, amounts: { hidden: -8200, counted: -8200 }, askedOn: chaseId });
      expect(kept.ok).toBe(true);
      const after = await tab(later(8));
      expect(after.state.pairs).toEqual({ [venmoId]: chaseId });
      expect([after.totals.totalPaid, after.totals.yourSpend, after.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
      expect(after.rows.every((r) => r.pairCheck === null)).toBe(true);
      expect((await undo(db, userId, "user", kept.ok ? kept.entry?.id : null)).ok).toBe(true);
      const undone = await tab(later(8));
      expect([undone.totals.totalPaid, undone.totals.yourSpend, undone.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
      expect(viewOf(undone, chaseId)?.pairCheck).toMatchObject({ dropped: { rowId: venmoId } });
    });

    test("D15 the side still here counts as the dropped one did, even when the bank files it as a transfer", async () => {
      await splitVenmoDropped({ category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_SAVINGS" });
      const t = await tab();
      expect(await typeOf(t, "c-82")).toBe("Spending");
      expect([t.totals.totalPaid, t.totals.yourSpend]).toEqual([8200, 4100]);
    });

    test("D15 the posted row arriving a sync after the turn, in words the pending rule matches: carried, the pair moves to it, counted once", async () => {
      const alex = await splitVenmoDropped();
      venmo.add(venmoPay({ id: "v-82", date: "2026-12-12" }));
      await syncVenmo();
      const t = await tab(later(8));
      expect(t.state.pairs).toEqual({ [await idOf("v-82")]: await idOf("c-82") });
      expect([t.totals.totalPaid, t.totals.yourSpend, t.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
      expect(t.rows.filter((r) => r.countsTwice || r.pairCheck || r.pendingPick)).toEqual([]);
    });

    test("D15 an unrelated posted payment ($15.00 to someone else) blocks nothing and is never asked about", async () => {
      const alex = await splitVenmoDropped();
      venmo.add(venmoPay({ id: "v-15", name: "Payment to Bob", amount: 15, date: "2026-12-14" }));
      await syncVenmo();
      const chaseId = await idOf("c-82");
      const t = await tab(later(8));
      expect(t.rows.filter((r) => r.countsTwice || r.pendingPick)).toEqual([]);
      expect([t.totals.totalPaid, t.totals.yourSpend, t.owedToYou.byPerson[alex]]).toEqual([8200 + 1500, 4100 + 1500, 4100]);
      expect((await change(db, userId, "user", { kind: "keepPair", hiddenRowId: await idOf("v-82-p"), amounts: { hidden: -8200, counted: -8200 }, askedOn: chaseId })).ok).toBe(true);
      const kept = await tab(later(8));
      expect([kept.totals.totalPaid, kept.totals.yourSpend, kept.owedToYou.byPerson[alex]]).toEqual([9700, 5600, 4100]);
    });

    /** The dropped Venmo you paired, and another pending Venmo like it, both dropped; one posted row could be either (E4). */
    const e4 = async () => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true }), venmoPay({ id: "v-82-q", pending: true }));
      chase.add(chaseVenmo({ name: "Online payment" }));
      await sync();
      expect((await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82-p") })).ok).toBe(true);
      expect((await change(db, userId, "user", { kind: "review", rowId: await idOf("v-82-q") })).ok).toBe(true);
      venmo.remove("v-82-p").remove("v-82-q").add(venmoPay({ id: "v-82", date: "2026-12-12" }));
      await syncVenmo();
    };
    const pick = async (pendingProviderId: string) => {
      const [posted, pending] = [await idOf("v-82"), await idOf(pendingProviderId)];
      return withUser(db, userId, (tx) => pickPending(tx, userId, { postedRowId: posted, pendingRowId: pending }));
    };

    test("D15 E4 the counted side dropped with another, and one posted row could be either: the pick asks, both marked, and picking counts it once", async () => {
      await e4();
      const t = await tab();
      const posted = await idOf("v-82");
      const chaseId = await idOf("c-82");
      expect(viewOf(t, posted)?.pendingPick?.length).toBe(2);
      expect([t.totals.totalPaid, viewOf(t, posted)?.countsTwice, viewOf(t, chaseId)?.countsTwice]).toEqual([16400, true, true]);
      // While it asks, the week's card waits.
      expect(viewOf(await tab(later(8)), chaseId)?.pairCheck).toBeNull();
      expect((await pick("v-82-p")).ok).toBe(true);
      const after = await tab();
      expect(after.state.pairs).toEqual({ [posted]: chaseId });
      expect(after.totals.totalPaid).toBe(8200);
      expect(after.rows.filter((r) => r.countsTwice)).toEqual([]);
    });

    test("D15 E4 picking the other pending row: nothing counts twice, and the week's card asks about the one you paired", async () => {
      await e4();
      expect((await pick("v-82-q")).ok).toBe(true);
      const t = await tab(later(8));
      expect(viewOf(t, await idOf("v-82"))?.pendingPick).toBeNull();
      expect(t.rows.filter((r) => r.countsTwice)).toEqual([]);
      expect(viewOf(t, await idOf("c-82"))?.pairCheck).toMatchObject({ dropped: { rowId: await idOf("v-82-p") } });
    });

    test("D15 E4 the posted row the bank modifies while the pick is open is still asked about, still marked", async () => {
      await e4();
      venmo.modify(venmoPay({ id: "v-82", date: "2026-12-12", amount: 84 }));
      await syncVenmo();
      const t = await tab();
      const posted = await idOf("v-82");
      expect(viewOf(t, posted)?.pendingPick?.length).toBe(2);
      expect([viewOf(t, posted)?.countsTwice, viewOf(t, await idOf("c-82"))?.countsTwice]).toEqual([true, true]);
    });

    test("D15 a posted row the bank names as the dropped one, its carry undone: you said they're apart, so nothing asks it, and the week's card asks", async () => {
      await splitVenmoDropped();
      venmo.add(venmoPay({ id: "v-82", pendingId: "v-82-p", date: "2026-12-12" }));
      await syncVenmo();
      const carried = (await history(db, userId)).find((e) => e.what === "Carried over");
      expect((await undo(db, userId, "user", carried?.id ?? null)).ok).toBe(true);
      const t = await tab(later(8));
      expect(viewOf(t, await idOf("v-82"))?.pendingPick).toBeNull();
      expect(viewOf(t, await idOf("c-82"))?.pairCheck).toMatchObject({ dropped: { rowId: await idOf("v-82-p") } });
    });

    test("D15 a posted row the bank names as the dropped one that wasn't carried: the pick asks it at once, both marked, and picking counts it once", async () => {
      const alex = await splitVenmoDropped();
      const pendingId = await idOf("v-82-p");
      // The bank's posted row, stored as the sync stores one, whose carry was refused: nothing moved to it.
      const [pending] = await withUser(db, userId, (tx) => tx.select().from(s.transactions).where(eq(s.transactions.id, pendingId)));
      if (!pending) throw new Error("no pending row");
      const { id: _i, createdAt: _c, removed: _r, removedAt: _ra, supersededById: _s, ...data } = pending;
      const [posted] = await withUser(db, userId, (tx) =>
        tx.insert(s.transactions).values({ ...data, providerTransactionId: "v-82", pendingTransactionId: "v-82-p", pending: false, postedDate: "2026-12-12" }).returning({ id: s.transactions.id }),
      );
      const postedId = posted?.id ?? "";
      const t = await tab();
      expect(viewOf(t, postedId)?.pendingPick).toEqual([pendingId]);
      expect([t.totals.totalPaid, viewOf(t, postedId)?.countsTwice, viewOf(t, await idOf("c-82"))?.countsTwice]).toEqual([16400, true, true]);
      expect((await withUser(db, userId, (tx) => pickPending(tx, userId, { postedRowId: postedId, pendingRowId: pendingId }))).ok).toBe(true);
      const after = await tab();
      expect([after.totals.totalPaid, after.totals.yourSpend, after.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
    });

    test("D15 a pick on a posted row from before your start date never holds back the week's card, and its answer saves as a draft", async () => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true, date: "2026-10-24" }), venmoPay({ id: "v-82-q", pending: true, date: "2026-10-24" }));
      chase.add(chaseVenmo({ name: "Online payment", date: "2026-10-26" }));
      await sync();
      expect((await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82-p") })).ok).toBe(true);
      expect((await change(db, userId, "user", { kind: "review", rowId: await idOf("v-82-q") })).ok).toBe(true);
      venmo.remove("v-82-p").remove("v-82-q").add(venmoPay({ id: "v-82", date: "2026-10-24" }));
      await syncVenmo();
      const chaseId = await idOf("c-82");
      // Checked, the Chase row is in To review only for the week's card.
      expect((await change(db, userId, "user", { kind: "review", rowId: chaseId })).ok).toBe(true);
      const t = await tab(later(8));
      const check = viewOf(t, chaseId)?.pairCheck;
      expect(check).toMatchObject({ dropped: { rowId: await idOf("v-82-p") } });
      const answer = { answer: { kind: "keepPair", hiddenRowId: check?.hiddenRowId, askedOn: chaseId, amounts: { hidden: check?.hidden, counted: check?.counted } } };
      expect(await saveDraft(db, userId, chaseId, answer, { version: rowVersion(t.state, chaseId), amount: -8200 }, later(8))).toMatchObject({ ok: true });
    });

    test("D15 E2 undoing the sync's carry of a split pending charge to the row the bank posted under its name: kept apart, never asked again", async () => {
      const person = await change(db, userId, "user", { kind: "createPerson", name: "Alex Chen" });
      const alex = person.ok ? (person.entry?.entityId ?? "") : "";
      const dinner = (extra: Txn = {}) => plaidTxn({ id: "lilia-p", account: CARD, amount: 40, name: "Lilia", date: "2026-12-18", category: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_RESTAURANT", ...extra });
      chase.add(dinner({ pending: true }));
      await syncChase();
      expect((await change(db, userId, "user", { kind: "splitEven", rowId: await idOf("lilia-p"), people: [ME, alex] })).ok).toBe(true);
      chase.remove("lilia-p").add(dinner({ id: "lilia", amount: 48, pendingId: "lilia-p" }));
      await syncChase();
      const carried = (await history(db, userId)).find((e) => e.what === "Carried over");
      expect((await undo(db, userId, "user", carried?.id ?? null)).ok).toBe(true);
      expect((await tab()).pendingPicks).toEqual({});
    });

    test("D15 undoing the carry that moved a pair's counted side to the row the bank posted under its name: kept apart, no pick, and the week's card asks", async () => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true }));
      chase.add(chaseVenmo({ name: "Online payment" }));
      await sync();
      expect((await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82-p") })).ok).toBe(true);
      // Venmo drops it and posts it under its name in the same sync: the carry moves the pair's counted side, no turn.
      venmo.remove("v-82-p").add(venmoPay({ id: "v-82", pendingId: "v-82-p", date: "2026-12-12" }));
      await syncVenmo();
      expect((await tab()).state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
      const carried = (await history(db, userId)).find((e) => e.what === "Carried over");
      expect((await undo(db, userId, "user", carried?.id ?? null)).ok).toBe(true);
      const t = await tab(later(8));
      expect(t.pendingPicks).toEqual({});
      expect(viewOf(t, await idOf("c-82"))?.pairCheck).toMatchObject({ dropped: { rowId: await idOf("v-82-p") } });
    });

    test("D15 a posted row from before your start date isn't asked about, and the week's card still asks", async () => {
      venmo.add(venmoPay({ id: "v-82-p", pending: true, date: "2026-10-24" }));
      chase.add(chaseVenmo({ name: "Online payment", date: "2026-10-26" }));
      await sync();
      expect((await change(db, userId, "user", { kind: "pairTransfer", hiddenRowId: await idOf("c-82"), countedRowId: await idOf("v-82-p") })).ok).toBe(true);
      venmo.remove("v-82-p").add(venmoPay({ id: "v-82", name: "Payment to Alex Chen", date: "2026-10-24" }));
      await syncVenmo();
      const t = await tab(later(8));
      expect(viewOf(t, await idOf("v-82"))?.pendingPick).toBeNull();
      expect(viewOf(t, await idOf("c-82"))?.pairCheck).toMatchObject({ dropped: { rowId: await idOf("v-82-p") } });
    });

    test("D15 E4 asks about other pending rows only: the dropped one you paired still gets the week's card", async () => {
      await splitVenmoDropped();
      venmo.add(venmoPay({ id: "s-p", pending: true, name: "Sam Park" }), venmoPay({ id: "s-q", pending: true, name: "Sam Park" }));
      await syncVenmo();
      expect((await change(db, userId, "user", { kind: "review", rowId: await idOf("s-p") })).ok).toBe(true);
      expect((await change(db, userId, "user", { kind: "review", rowId: await idOf("s-q") })).ok).toBe(true);
      venmo.remove("s-p").remove("s-q").add(venmoPay({ id: "s-82", name: "Sam Park", date: "2026-12-12" }));
      await syncVenmo();
      const t = await tab(later(8));
      expect(viewOf(t, await idOf("s-82"))?.pendingPick?.length).toBe(2);
      expect(viewOf(t, await idOf("c-82"))?.pairCheck).toMatchObject({ dropped: { rowId: await idOf("v-82-p") } });
    });

    test("D15 history reads as before: the sync's turn and Keep paired show on the Chase row as on the Venmo, a carry on the row it went to", async () => {
      await splitVenmoDropped();
      const chaseId = await idOf("c-82");
      const venmoId = await idOf("v-82-p");
      expect((await change(db, userId, "user", { kind: "keepPair", hiddenRowId: venmoId, amounts: { hidden: -8200, counted: -8200 }, askedOn: chaseId })).ok).toBe(true);
      const shown = async (rowId: string, whats: string[]) => {
        const { entries, versions, others } = await historyWithVersions(db, userId, rowId);
        const state = (await tab()).state;
        return entries.filter((e) => whats.includes(e.what)).map((e) => [e.what, onOf(state, e, rowId, versions, others, "2026").on ?? null]);
      };
      expect(await shown(chaseId, ["Counts instead", "Same money"])).toEqual([
        ["Same money", null],
        ["Counts instead", "Alex Chen"],
        ["Same money", "Alex Chen"],
      ]);
      // The first is pairing them by hand, made on the Chase row, as on main.
      expect(await shown(venmoId, ["Counts instead", "Same money"])).toEqual([
        ["Same money", "Online payment"],
        ["Counts instead", null],
        ["Same money", null],
      ]);
      // It posts after all: the carry shows on the row it went to, and on the pending one as made there.
      venmo.add(venmoPay({ id: "v-82", pendingId: "v-82-p", date: "2026-12-12" }));
      await syncVenmo();
      const postedId = await idOf("v-82");
      expect(await shown(postedId, ["Carried over"])).toEqual([["Carried over", null]]);
      expect((await shown(venmoId, ["Carried over"]))[0]?.[1]).not.toBeNull();
    });

    test("D15 Not the same money after the counted side dropped: the Chase row keeps the split, counted once", async () => {
      const alex = await splitVenmoDropped();
      const chaseId = await idOf("c-82");
      const venmoId = await idOf("v-82-p");
      expect((await change(db, userId, "user", { kind: "unpair", hiddenRowId: venmoId, askedOn: chaseId })).ok).toBe(true);
      const t = await tab(later(8));
      expect(t.state.pairs).toEqual({});
      expect([t.totals.totalPaid, t.totals.yourSpend, t.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
    });

    test("D15 the dropped counted side posts after all: the pair moves to the posted row, nothing counts twice", async () => {
      const alex = await splitVenmoDropped();
      venmo.add(venmoPay({ id: "v-82", pendingId: "v-82-p" }));
      await syncVenmo();
      const t = await tab(later(9));
      expect(t.state.pairs).toEqual({ [await idOf("v-82")]: await idOf("c-82") });
      expect([t.totals.totalPaid, t.totals.yourSpend, t.owedToYou.byPerson[alex]]).toEqual([8200, 4100, 4100]);
      expect(t.rows.every((r) => r.pairCheck === null)).toBe(true);
    });

    test("D15 Not the same money: unpaired with history and Undo, the Venmo counts on its own, nothing kept apart", async () => {
      await chaseDropped();
      const venmoId = await idOf("v-82");
      const chaseId = await idOf("c-82-p");
      const unpaired = await change(db, userId, "user", { kind: "unpair", hiddenRowId: chaseId, askedOn: venmoId });
      expect(unpaired.ok && unpaired.entry?.what).toBe("Unpaired");
      const t = await tab(later(8));
      expect(t.state.pairs).toEqual({});
      expect(t.state.apart).toEqual({});
      expect(t.totals.totalPaid).toBe(8200);
      expect(t.rows.every((r) => r.pairCheck === null)).toBe(true);
      expect((await undo(db, userId, "user", unpaired.ok ? unpaired.entry?.id : null)).ok).toBe(true);
      expect((await tab(later(8))).state.pairs).toEqual({ [chaseId]: venmoId });
    });

    test("D15 an answer names the pair's own rows: askedOn another row is refused", async () => {
      await chaseDropped();
      const chaseId = await idOf("c-82-p");
      const other = await idOf("v-82");
      expect(await change(db, userId, "user", { kind: "keepPair", hiddenRowId: chaseId, amounts: { hidden: -8200, counted: -8200 }, askedOn: chaseId })).toEqual({ ok: false, error: "That row isn't paired" });
      expect(await change(db, userId, "user", { kind: "unpair", hiddenRowId: other })).toEqual({ ok: false, error: "That row isn't paired" });
    });

    test("D15 in To review the answer is the card's draft, filed under the side still here, and Save keeps the pair", async () => {
      await chaseDropped();
      const venmoId = await idOf("v-82");
      const chaseId = await idOf("c-82-p");
      const t = await tab(later(8));
      const seen = { version: rowVersion(t.state, venmoId), amount: -8200 };
      const keep = { answer: { kind: "keepPair", hiddenRowId: chaseId, askedOn: venmoId, amounts: { hidden: -8200, counted: -8200 } } };
      expect((await saveDraft(db, userId, venmoId, keep, seen)).ok).toBe(true);
      expect((await readDrafts(db, userId)).map((d) => [d.rowId, d.status])).toEqual([[venmoId, "ready"]]);
      expect((await confirmDrafts(db, userId, [venmoId], "confirm")).confirmed).toEqual([venmoId]);
      const after = await tab(later(8));
      expect(after.state.pairKept[chaseId]).toEqual({ hidden: -8200, counted: -8200, dropped: true });
      expect(after.rows.every((r) => r.pairCheck === null)).toBe(true);
    });

    test("D15 a pending row that posts in the week moves its pair and never asks", async () => {
      await chaseDropped();
      chase.add(chaseVenmo({ id: "c-82", name: "Online payment", pendingId: "c-82-p" }));
      await syncChase();
      const t = await tab(later(30));
      expect(t.state.pairs).toEqual({ [await idOf("c-82")]: await idOf("v-82") });
      expect(t.rows.every((r) => r.pairCheck === null)).toBe(true);
    });
  });

  describe("D14 a pair whose two sides come to differ in amount", () => {
    /** Alex's $82.00 Venmo paired with the Chase row still pending; Chase then posts it at $84.00, naming the pending row. */
    const postedAt84 = async () => {
      chase.add(chaseVenmo({ id: "c-82-p", pending: true }));
      venmo.add(venmoPay());
      await sync();
      chase.remove("c-82-p").add(chaseVenmo({ amount: 84, pendingId: "c-82-p" }));
      await syncChase();
      return tab();
    };
    const viewOf = (t: Awaited<ReturnType<typeof tab>>, id: string) => t.rows.find((r) => r.row.id === id);

    test("D14 Chase posts at $84.00 beside the $82.00 Venmo: still paired, counted once, and To review asks", async () => {
      const t = await postedAt84();
      const chaseId = await idOf("c-82");
      expect(t.state.pairs).toEqual({ [chaseId]: await idOf("v-82") });
      expect(t.totals.totalPaid).toBe(8200);
      expect(viewOf(t, chaseId)?.pairCheck).toEqual({ hiddenRowId: chaseId, hidden: -8400, counted: -8200 });
      expect(t.toReview).toContain(chaseId);
      // Nothing is unpaired on its own, whatever runs next.
      expect(await runPairing(db, userId)).toMatchObject({ paired: [], unpaired: [] });
    });

    test("D14 Keep paired: the question goes, with history and Undo; a new amount on either side asks again", async () => {
      await postedAt84();
      const chaseId = await idOf("c-82");
      const kept = await change(db, userId, "user", { kind: "keepPair", hiddenRowId: chaseId, amounts: { hidden: -8400, counted: -8200 } });
      expect(kept.ok).toBe(true);
      const after = await tab();
      expect(viewOf(after, chaseId)?.pairCheck).toBeNull();
      expect(after.toReview).not.toContain(chaseId);
      expect(after.totals.totalPaid).toBe(8200);
      expect(kept.ok && kept.entry?.what).toBe("Same money");

      // Undo puts the question back.
      expect((await undo(db, userId, "user", kept.ok ? kept.entry?.id : null)).ok).toBe(true);
      expect(viewOf(await tab(), chaseId)?.pairCheck).toEqual({ hiddenRowId: chaseId, hidden: -8400, counted: -8200 });
      expect((await change(db, userId, "user", { kind: "keepPair", hiddenRowId: chaseId, amounts: { hidden: -8400, counted: -8200 } })).ok).toBe(true);

      // Venmo sends a new version at $83.00: Tab asks again, about the amounts now.
      venmo.modify(venmoPay({ amount: 83 }));
      await syncVenmo();
      const again = await tab();
      expect(viewOf(again, chaseId)?.pairCheck).toEqual({ hiddenRowId: chaseId, hidden: -8400, counted: -8300 });
      expect(again.state.pairs).toEqual({ [chaseId]: await idOf("v-82") });
    });

    test("D14 what you kept moves with the row to its next version: a new version at the same amount doesn't ask again", async () => {
      await postedAt84();
      const chaseId = await idOf("c-82");
      expect((await change(db, userId, "user", { kind: "keepPair", hiddenRowId: chaseId, amounts: { hidden: -8400, counted: -8200 } })).ok).toBe(true);
      chase.modify(chaseVenmo({ amount: 84, name: "VENMO PAYMENT 1023", pendingId: "c-82-p" }));
      await syncChase();
      const t = await tab();
      const next = await idOf("c-82");
      expect(next).not.toBe(chaseId);
      expect(t.state.pairs).toEqual({ [next]: await idOf("v-82") });
      expect(t.rows.find((r) => r.row.id === next)?.pairCheck).toBeNull();
    });

    test("D14 Keep paired at amounts that changed since you looked is refused: nothing is kept you didn't see", async () => {
      await postedAt84();
      const stale = await change(db, userId, "user", { kind: "keepPair", hiddenRowId: await idOf("c-82"), amounts: { hidden: -8200, counted: -8200 } });
      expect(stale).toEqual({ ok: false, error: "The amounts changed since you looked: check them again" });
    });

    test("D14 Not the same money: each counts on its own, and Tab never pairs the two again on its own", async () => {
      await postedAt84();
      const chaseId = await idOf("c-82");
      // Kept first, then unpaired: what you kept it at goes with the pair.
      expect((await change(db, userId, "user", { kind: "keepPair", hiddenRowId: chaseId, amounts: { hidden: -8400, counted: -8200 } })).ok).toBe(true);
      expect((await change(db, userId, "user", { kind: "unpair", hiddenRowId: chaseId })).ok).toBe(true);
      expect((await tab()).state.pairKept).toEqual({});
      await runPairing(db, userId);
      const t = await tab();
      expect(t.state.pairs).toEqual({});
      expect(t.totals.totalPaid).toBe(8200 + 8400);
      expect(viewOf(t, chaseId)?.pairCheck).toBeNull();
    });

    test("D14 in To review the answer is a draft: Keep paired saves on Save; a new amount before Save asks you to look again", async () => {
      const t = await postedAt84();
      const chaseId = await idOf("c-82");
      const row = t.state.ledger.rows.find((r) => r.id === chaseId)!;
      const seen = { version: rowVersion(t.state, chaseId), amount: row.amount };
      const keep = { answer: { kind: "keepPair", hiddenRowId: chaseId, amounts: { hidden: -8400, counted: -8200 } } };
      expect((await saveDraft(db, userId, chaseId, keep, seen)).ok).toBe(true);
      expect((await readDrafts(db, userId)).map((d) => [d.rowId, d.status])).toEqual([[chaseId, "ready"]]);
      // Venmo changes before Save: the draft waits for you to look again, and saves nothing.
      venmo.modify(venmoPay({ amount: 83 }));
      await syncVenmo();
      expect((await readDrafts(db, userId)).map((d) => d.status)).toEqual(["look"]);
      expect((await confirmDrafts(db, userId, [chaseId], "confirm")).confirmed).toEqual([]);
      // Back at $82.00: its pair is a new version, so the draft still asks you to look; answered again (Next), Save keeps the pair.
      venmo.modify(venmoPay({ amount: 82, name: 'Alex Chen "dinner!"' }));
      await syncVenmo();
      expect((await readDrafts(db, userId)).map((d) => d.status)).toEqual(["look"]);
      const now = await tab();
      expect((await saveDraft(db, userId, chaseId, keep, { version: rowVersion(now.state, chaseId), amount: row.amount })).ok).toBe(true);
      expect((await confirmDrafts(db, userId, [chaseId], "confirm")).confirmed).toEqual([chaseId]);
      const after = await tab();
      expect(after.rows.find((r) => r.row.id === chaseId)?.pairCheck).toBeNull();
      expect(after.state.pairKept[chaseId]).toEqual({ hidden: -8400, counted: -8200 });
    });

    test("D14 D9 a card payment whose checking side posts at another amount stays paired and asks: the card rule's re-check never takes it apart", async () => {
      const out = (extra: Txn = {}) =>
        plaidTxn({ id: "c-pay", account: CHECKING, amount: 500, name: "CHASE CREDIT CRD AUTOPAY", date: "2026-12-09", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });
      chase.add(out({ id: "c-pay-p", pending: true }), plaidTxn({ id: "card-in", account: CARD, amount: -500, name: "Payment Thank You-Mobile", date: "2026-12-09", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
      await syncChase();
      chase.remove("c-pay-p").add(out({ amount: 505, pendingId: "c-pay-p" }));
      await syncChase();
      const payId = await idOf("c-pay");
      const t = await tab();
      expect(t.state.pairs).toEqual({ [payId]: await idOf("card-in") });
      expect(t.rows.find((r) => r.row.id === payId)?.pairCheck).toEqual({ hiddenRowId: payId, hidden: -50500, counted: 50000 });
      expect(await runPairing(db, userId)).toMatchObject({ unpaired: [] });
    });

    test("D14 Keep paired twice says it's kept already, not that the amounts match", async () => {
      await postedAt84();
      const keep = { kind: "keepPair" as const, hiddenRowId: await idOf("c-82"), amounts: { hidden: -8400, counted: -8200 } };
      expect((await change(db, userId, "user", keep)).ok).toBe(true);
      expect(await change(db, userId, "user", keep)).toEqual({ ok: false, error: "You kept these two paired already" });
    });

    test("D14 two rows at the same amount never ask", async () => {
      chase.add(chaseVenmo());
      venmo.add(venmoPay());
      await sync();
      const t = await tab();
      expect(t.rows.every((r) => r.pairCheck === null)).toBe(true);
      const refused = await change(db, userId, "user", { kind: "keepPair", hiddenRowId: await idOf("c-82"), amounts: { hidden: -8200, counted: -8200 } });
      expect(refused).toEqual({ ok: false, error: "Those two are the same amount already" });
    });
  });
});
