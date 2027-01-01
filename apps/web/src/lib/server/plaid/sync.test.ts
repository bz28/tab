import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { ME } from "@tab/ledger";

import { droppedLines } from "@/lib/labels/sheets";
import { readTab } from "@/lib/server/labels/read";
import { change, history } from "@/lib/server/labels/write-path";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";
import { LOGIN_REQUIRED, MUTATION_DURING_PAGINATION } from "./api";
import { connect, disconnect, linkToken, reconnected } from "./items";
import { VENMO_INSTITUTION } from "./kind";
import { labelsLeftBehind, pendingToPick, pickPending } from "./questions";
import { type SyncDeps, syncItem } from "./sync";

/**
 * The sync against a real database and a fake Plaid bank: pending rows
 * posting, bank edits, removals, paging, expired logins, connecting and
 * disconnecting. Labels are made and carried through the real write path.
 * Every id, name and token is made up.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64"); // a fake test key
const SAPPHIRE = "acct-sapphire";

describe.skipIf(!serverUrl)("sync", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let bank: FakeBank;
  let alex: string;
  let deps: SyncDeps;
  let userId: string;
  let itemId: string;
  let logs: string[];

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
  });
  afterAll(() => drop?.());

  beforeEach(async () => {
    bank = new FakeBank().account(SAPPHIRE, "Chase Sapphire", "4821", "credit", "credit card").account("acct-checking", "Chase Checking", "0193");
    deps = { db, plaid: bank, tokenKey: KEY };
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    const [item] = await withUser(db, userId, (tx) =>
      tx
        .insert(s.plaidItems)
        .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-12-08T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id }),
    );
    itemId = item!.id;
    await change(db, userId, "user", { kind: "createPerson", name: "Alex" });
    alex = (await readTab(db, userId)).state.ledger.people.find((p) => p.name === "Alex")!.id;
    logs = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
    }
  });
  afterEach(() => {
    // I3 and I2: whatever the sync logged in this test holds no token, no account number or mask, and no Plaid ids.
    const all = logs.join("\n");
    expect(all).not.toContain(bank.accessToken);
    expect(all).not.toMatch(/access-(sandbox|production)-/);
    // Tab's own ids are random UUIDs and can contain "4821" by chance: look for a mask outside them.
    expect(all.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")).not.toMatch(/4821|0193/);
    expect(all).not.toContain("acct-");
    expect(all).not.toMatch(/"(t|p|pend|post|fee|row)-[\w-]+"/);
    vi.restoreAllMocks();
  });

  const rows = () =>
    withUser(db, userId, (tx) => tx.select().from(s.transactions).orderBy(s.transactions.providerTransactionId, s.transactions.version));
  const rowOf = async (providerId: string, version = 1) => (await rows()).find((r) => r.providerTransactionId === providerId && r.version === version)!;
  /** Splits a row evenly with Alex, through the write path. */
  const split = async (rowId: string) => {
    const result = await change(db, userId, "user", { kind: "splitEven", rowId, people: [ME, alex] });
    if (!result.ok) throw new Error(result.error);
  };
  /** A row's shares as the ledger sees them (current rows only), e.g. { me: -2400, alex: -2400 }. */
  const sharesOf = async (rowId: string) => {
    const { state } = await readTab(db, userId);
    const labels = state.ledger.labels[rowId];
    return labels && { mode: labels.mode, toConfirm: labels.toConfirm ?? false, shares: Object.fromEntries(labels.shares.map((x) => [x.person === ME ? "me" : "alex", x.amount])) };
  };
  const carriedBySync = async () => (await history(db, userId)).filter((e) => e.who === "sync" && e.what === "Carried over");
  const sync = () => syncItem(deps, itemId);

  const lilia = (o: Partial<Parameters<typeof plaidTxn>[0]> = {}) => plaidTxn({ id: "pend-lilia", account: SAPPHIRE, amount: 40, name: "Lilia", date: "2026-12-18", pending: true, ...o });

  test("E10 Plaid's signs: money out is always negative in Tab, in whole cents", async () => {
    bank.add(
      plaidTxn({ id: "t-whole-foods", account: SAPPHIRE, amount: 86.4, name: "Whole Foods", date: "2026-12-08" }),
      plaidTxn({ id: "t-refund", account: SAPPHIRE, amount: -40, name: "Carbone refund", date: "2026-12-09" }),
    );
    await sync();
    expect((await rowOf("t-whole-foods")).amountCents).toBe(-8640);
    expect((await rowOf("t-refund")).amountCents).toBe(4000);
  });

  const cardOut = (o: Partial<Parameters<typeof plaidTxn>[0]> = {}) =>
    plaidTxn({ id: "t-card-out", account: "acct-checking", amount: 1500, name: "Payment to Chase card ending 4821", date: "2026-12-22", ...o });
  const cardIn = (o: Partial<Parameters<typeof plaidTxn>[0]> = {}) => plaidTxn({ id: "t-card-in", account: SAPPHIRE, amount: -1500, name: "Payment thank you", date: "2026-12-22", ...o });
  const current = async (providerId: string) => (await rows()).filter((r) => r.providerTransactionId === providerId && !r.supersededById).at(-1)!;

  test("D3 the sync pairs transfers once the rows are in: a card payment out of checking and into the card counts once", async () => {
    bank.add(cardOut(), cardIn());
    expect(await sync()).toMatchObject({ status: "ok", added: 2, paired: 1 });
    const { state } = await readTab(db, userId);
    expect(state.pairs[(await rowOf("t-card-out")).id]).toBe((await rowOf("t-card-in")).id);
    expect((await history(db, userId)).filter((e) => e.who === "sync" && e.what === "Same money")).toHaveLength(1);
    expect(await sync()).toMatchObject({ status: "ok", paired: 0 });
  });

  test("D7 rows you unpaired stay apart when the bank sends a new version of one", async () => {
    bank.add(cardOut(), cardIn());
    await sync();
    const out = (await rowOf("t-card-out")).id;
    expect((await change(db, userId, "user", { kind: "unpair", hiddenRowId: out })).ok).toBe(true);
    bank.modify(cardIn({ name: "Payment thank you - web" }));
    expect(await sync()).toMatchObject({ status: "ok", modified: 1, paired: 0 });
    const v2 = (await current("t-card-in")).id;
    const { state } = await readTab(db, userId);
    expect(state.pairs[out]).toBeUndefined();
    expect([state.apart[v2], state.apart[out]]).toEqual([[out], [v2]]);
  });

  test("D7 'neither' on a tie sticks when the bank sends a new version of a candidate", async () => {
    bank.add(cardOut(), cardIn(), cardIn({ id: "t-card-in-2", date: "2026-12-23" }));
    await sync();
    const out = (await rowOf("t-card-out")).id;
    expect((await readTab(db, userId)).ties[out]).toHaveLength(2);
    expect((await change(db, userId, "user", { kind: "pickTie", rowId: out, pick: null })).ok).toBe(true);
    bank.modify(cardIn({ id: "t-card-in-2", date: "2026-12-23", name: "Payment thank you - web" }));
    expect(await sync()).toMatchObject({ status: "ok", modified: 1, paired: 0 });
    const { state, ties } = await readTab(db, userId);
    expect([state.pairs[out], ties[out]]).toEqual([undefined, undefined]);
    expect(state.apart[(await current("t-card-in-2")).id]).toEqual([out]);
  });

  test("E1 sync twice: nothing changes", async () => {
    bank.add(lilia(), plaidTxn({ id: "t-tacos", account: SAPPHIRE, amount: 80, name: "Los Tacos No. 1", date: "2026-12-10" }));
    expect(await sync()).toMatchObject({ status: "ok", added: 2 });
    const before = await rows();
    expect(await sync()).toMatchObject({ status: "ok", added: 0, modified: 0, removed: 0, unchanged: 0 });
    // Even the same pages sent again (a lost cursor) change nothing.
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ syncCursor: null }).where(eq(s.plaidItems.id, itemId)));
    expect(await sync()).toMatchObject({ status: "ok", added: 0, modified: 0, unchanged: 2 });
    expect(await rows()).toEqual(before);
  });

  test("E2 pending $40 posts as $48 and the bank names the pending row: labels carry over, the even split re-splits", async () => {
    bank.add(lilia());
    await sync();
    const pending = await rowOf("pend-lilia");
    await split(pending.id);

    bank.remove("pend-lilia").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-20", authorizedDate: "2026-12-18", pendingId: "pend-lilia" }));
    expect(await sync()).toMatchObject({ removed: 1, added: 1, carried: 1 });
    const posted = await rowOf("post-lilia");
    expect(posted).toMatchObject({ amountCents: -4800, pending: false, pendingTransactionId: "pend-lilia" });
    expect((await rowOf("pend-lilia")).removed).toBe(true);
    expect(await sharesOf(posted.id)).toEqual({ mode: "even", toConfirm: false, shares: { me: -2400, alex: -2400 } });
    expect(await sharesOf(pending.id)).toBeUndefined();
    // Written to history as the sync, so it can be undone.
    expect(await carriedBySync()).toHaveLength(1);
  });

  test("E3 the bank doesn't name the pending row: the rule finds the one match and labels carry over", async () => {
    bank.add(lilia(), plaidTxn({ id: "pend-other", account: SAPPHIRE, amount: 40, name: "Joe's Pizza", date: "2026-12-18", pending: true }));
    await sync();
    const pending = await rowOf("pend-lilia");
    await split(pending.id);
    await split((await rowOf("pend-other")).id);

    bank.remove("pend-lilia").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 48, name: "LILIA ", date: "2026-12-20", authorizedDate: "2026-12-19" }));
    expect(await sync()).toMatchObject({ carried: 1 });
    expect(await sharesOf((await rowOf("post-lilia")).id)).toEqual({ mode: "even", toConfirm: false, shares: { me: -2400, alex: -2400 } });
    expect(await sharesOf((await rowOf("pend-other")).id)).toBeDefined();
  });

  test("E3 the rule's limits: more than 35% more, over 5 days, another account or merchant don't match", async () => {
    bank.add(lilia());
    await sync();
    await split((await rowOf("pend-lilia")).id);
    bank.remove("pend-lilia").add(
      plaidTxn({ id: "post-tip-too-big", account: SAPPHIRE, amount: 54.01, name: "Lilia", date: "2026-12-20" }),
      plaidTxn({ id: "post-too-late", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-24" }),
      plaidTxn({ id: "post-other-account", account: "acct-checking", amount: 48, name: "Lilia", date: "2026-12-20" }),
      plaidTxn({ id: "post-other-merchant", account: SAPPHIRE, amount: 48, name: "Carbone", date: "2026-12-20" }),
    );
    expect(await sync()).toMatchObject({ carried: 0 });
    expect(await carriedBySync()).toEqual([]);
  });

  test("E4 two pending rows could match: nothing moves, you pick, then the labels move", async () => {
    bank.add(lilia(), lilia({ id: "pend-lilia-2", amount: 42 }));
    await sync();
    const [first, second] = [await rowOf("pend-lilia"), await rowOf("pend-lilia-2")];
    await split(first.id);
    await split(second.id);

    bank.remove("pend-lilia", "pend-lilia-2").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-20" }));
    expect(await sync()).toMatchObject({ carried: 0 });
    const posted = await rowOf("post-lilia");
    expect(await sharesOf(posted.id)).toBeUndefined();
    const open = await withUser(db, userId, (tx) => pendingToPick(tx));
    expect(open).toEqual([{ postedRowId: posted.id, pendingRowIds: expect.arrayContaining([first.id, second.id]) }]);

    expect(await withUser(db, userId, (tx) => pickPending(tx, userId, { postedRowId: posted.id, pendingRowId: posted.id }))).toEqual({ ok: false, error: "That isn't one of the rows to pick from" });
    expect(await withUser(db, userId, (tx) => pickPending(tx, userId, { postedRowId: posted.id, pendingRowId: second.id }))).toMatchObject({ ok: true });
    expect(await sharesOf(posted.id)).toEqual({ mode: "even", toConfirm: false, shares: { me: -2400, alex: -2400 } });
    expect((await history(db, userId)).at(-1)).toMatchObject({ who: "user", what: "Carried over" });
    expect(await withUser(db, userId, (tx) => pendingToPick(tx))).toEqual([]);
  });

  test("E4 only a pending row the bank dropped can hand its labels on when you ask", async () => {
    bank.add(plaidTxn({ id: "t-a", account: SAPPHIRE, amount: 40, name: "Lilia", date: "2026-12-18" }), plaidTxn({ id: "t-b", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-19" }));
    await sync();
    await split((await rowOf("t-a")).id);
    const refused = await change(db, userId, "user", { kind: "carryOver", fromRowId: (await rowOf("t-a")).id, toRowId: (await rowOf("t-b")).id });
    expect(refused).toEqual({ ok: false, error: "Only a pending row the bank swapped out can hand its labels on" });
  });

  test("E5 custom split, tip added: the tip is spread in proportion and flagged for you to confirm", async () => {
    bank.add(lilia());
    await sync();
    const pending = await rowOf("pend-lilia");
    const custom = await change(db, userId, "user", { kind: "splitCustom", rowId: pending.id, shares: [{ person: ME, amount: -1000 }, { person: alex, amount: -3000 }] });
    expect(custom.ok).toBe(true);
    bank.remove("pend-lilia").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 50, name: "Lilia", date: "2026-12-20", pendingId: "pend-lilia" }));
    await sync();
    expect(await sharesOf((await rowOf("post-lilia")).id)).toEqual({ mode: "custom", toConfirm: true, shares: { me: -1250, alex: -3750 } });
  });

  test("E6 the bank drops a pending charge: the row is marked removed and its links are flagged", async () => {
    bank.add(lilia(), plaidTxn({ id: "t-venmo-alex", account: "acct-checking", amount: -20, name: "Venmo from Alex", date: "2026-12-19" }));
    await sync();
    const pending = await rowOf("pend-lilia");
    const payback = await rowOf("t-venmo-alex");
    const link = await withUser(db, userId, async (tx) => {
      const [alex] = await tx.insert(s.people).values({ userId, name: "Alex" }).returning();
      const [share] = await tx.insert(s.shares).values({ userId, transactionId: pending.id, personId: alex!.id, amountCents: -2000 }).returning();
      const [made] = await tx.insert(s.links).values({ userId, incomingTransactionId: payback.id, shareId: share!.id, amountCents: 2000 }).returning();
      return made!;
    });
    const dropped = async () => droppedLines((await readTab(db, userId)).state).map((l) => l.words);
    expect(await dropped()).toEqual([]);

    bank.remove("pend-lilia");
    await sync();
    expect((await rowOf("pend-lilia")).removed).toBe(true);
    // Flagged on the payment still here, with the link itself kept (it counts again if the charge posts under a new id).
    expect(await dropped()).toEqual(["The bank dropped Lilia: relink Alex's $20.00"]);
    expect(await withUser(db, userId, (tx) => tx.select({ id: s.links.id }).from(s.links))).toEqual([{ id: link.id }]);
  });

  test("E7 the bank renames a merchant or changes its category: your labels stay, the bank's version is kept underneath", async () => {
    const v1 = plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "WHOLEFDS #123", date: "2026-12-08", category: "GENERAL_MERCHANDISE" });
    bank.add(v1);
    await sync();
    const old = await rowOf("t-wf");
    await split(old.id);

    bank.modify(plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "Whole Foods", date: "2026-12-08", category: "FOOD_AND_DRINK" }));
    expect(await sync()).toMatchObject({ modified: 1, carried: 1 });
    const [kept, next] = [await rowOf("t-wf", 1), await rowOf("t-wf", 2)];
    expect(kept).toMatchObject({ merchant: "WHOLEFDS #123", supersededById: next.id, raw: v1 });
    expect(next).toMatchObject({ merchant: "Whole Foods", supersededById: null, removed: false });
    expect(await sharesOf(next.id)).toEqual({ mode: "even", toConfirm: false, shares: { me: -4320, alex: -4320 } });
    expect((await readTab(db, userId)).state.ledger.rows.map((r) => r.id)).toEqual([next.id]);

    // The same edit again is no edit.
    bank.modify(plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "Whole Foods", date: "2026-12-08", category: "FOOD_AND_DRINK" }));
    expect(await sync()).toMatchObject({ modified: 0, unchanged: 1 });
  });

  test("E7 E6 a row the bank edits on one page and drops on a later one keeps your labels on its last version, marked removed", async () => {
    bank.add(plaidTxn({ id: "t-lilia", account: SAPPHIRE, amount: 48, name: "LILIA", date: "2026-12-20" }));
    await sync();
    await split((await rowOf("t-lilia")).id);
    // One sync, two pages: the new version, then the bank drops it.
    bank.pageSize = 1;
    bank.modify(plaidTxn({ id: "t-lilia", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-20" }));
    bank.remove("t-lilia");
    expect(await sync()).toMatchObject({ modified: 1, removed: 1, carried: 1 });
    const [kept, next] = [await rowOf("t-lilia", 1), await rowOf("t-lilia", 2)];
    expect(kept.supersededById).toBe(next.id);
    expect(next).toMatchObject({ removed: true, supersededById: null });
    expect(await sharesOf(next.id)).toEqual({ mode: "even", toConfirm: false, shares: { me: -2400, alex: -2400 } });
  });

  test("E7 the bank edits a charge you refunded (the charge itself untouched): the refund follows the new version", async () => {
    bank.add(
      plaidTxn({ id: "t-carbone", account: SAPPHIRE, amount: 100, name: "CARBONE NYC", date: "2026-12-06" }),
      plaidTxn({ id: "t-carbone-refund", account: SAPPHIRE, amount: -40, name: "Carbone refund", date: "2026-12-09" }),
    );
    await sync();
    const refund = await rowOf("t-carbone-refund");
    const made = await change(db, userId, "user", { kind: "refund", rowId: refund.id, of: (await rowOf("t-carbone")).id });
    expect(made.ok).toBe(true);

    bank.modify(plaidTxn({ id: "t-carbone", account: SAPPHIRE, amount: 100, name: "Carbone", date: "2026-12-06" }));
    expect(await sync()).toMatchObject({ modified: 1, carried: 1 });
    const v2 = await rowOf("t-carbone", 2);
    const { state, totals } = await readTab(db, userId);
    expect(state.ledger.labels[refund.id]?.refundOf).toBe(v2.id);
    expect(totals.yourSpend).toBe(6000); // $100 less the $40 refund
  });

  test("E7 when your labels can't move to the bank's new version, the old version is named for you", async () => {
    bank.add(plaidTxn({ id: "t-flip", account: SAPPHIRE, amount: 30, name: "Venmo Jordan", date: "2026-12-11" }));
    await sync();
    await split((await rowOf("t-flip")).id);
    // The bank flips it to money in: not the same purchase, so the write path refuses to move a split onto it.
    bank.modify(plaidTxn({ id: "t-flip", account: SAPPHIRE, amount: -30, name: "Venmo Jordan", date: "2026-12-11" }));
    expect(await sync()).toMatchObject({ modified: 1, carried: 0 });
    expect(await withUser(db, userId, labelsLeftBehind)).toEqual([{ accountId: (await rowOf("t-flip")).accountId, merchant: "Venmo Jordan", day: "2026-12-11" }]);
  });

  test("E7 labels that did move to the new version leave nothing to name", async () => {
    bank.add(plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "WHOLEFDS", date: "2026-12-08" }));
    await sync();
    await split((await rowOf("t-wf")).id);
    bank.modify(plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "Whole Foods", date: "2026-12-08" }));
    expect(await sync()).toMatchObject({ carried: 1 });
    expect(await withUser(db, userId, labelsLeftBehind)).toEqual([]);
    // And the next sync doesn't carry again.
    expect(await sync()).toMatchObject({ carried: 0 });
  });

  test("E3 a pending row whose labels already moved never competes again", async () => {
    bank.add(lilia({ id: "pend-1", name: "Blue Bottle", date: "2026-12-14" }));
    await sync();
    await split((await rowOf("pend-1")).id);
    bank.remove("pend-1").add(plaidTxn({ id: "post-1", account: SAPPHIRE, amount: 40, name: "Blue Bottle", date: "2026-12-15", pendingId: "pend-1" }));
    await sync();
    bank.add(lilia({ id: "pend-3", name: "Blue Bottle", date: "2026-12-15" }));
    await sync();
    await split((await rowOf("pend-3")).id);
    bank.remove("pend-3").add(plaidTxn({ id: "post-3", account: SAPPHIRE, amount: 44, name: "Blue Bottle", date: "2026-12-16" }));
    expect(await sync()).toMatchObject({ carried: 1 });
    expect(await sharesOf((await rowOf("post-3")).id)).toEqual({ mode: "even", toConfirm: false, shares: { me: -2200, alex: -2200 } });
    expect(await withUser(db, userId, (tx) => pendingToPick(tx))).toEqual([]);
  });

  test("E8 first connect: 2 years of rows over many pages, every row exactly once", async () => {
    bank.pageSize = 50;
    const days = Array.from({ length: 730 }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10));
    bank.add(...days.flatMap((day, i) => [plaidTxn({ id: `row-${i}-a`, account: SAPPHIRE, amount: 12.34, name: "Coffee", date: day }), plaidTxn({ id: `row-${i}-b`, account: "acct-checking", amount: -1, name: "Interest", date: day })]));
    // The bank changes mid-paging once: Plaid says start again from the first cursor.
    bank.failNext(MUTATION_DURING_PAGINATION);
    expect(await sync()).toMatchObject({ added: 1460 });
    expect(bank.cursorsAsked[0]).toBeNull();
    expect(bank.cursorsAsked[1]).toBeNull();
    const all = await rows();
    expect(all).toHaveLength(1460);
    expect(new Set(all.map((r) => r.providerTransactionId)).size).toBe(1460);
    // Rows bought before your start date (Dec 1, 2026: a week before you connected on Dec 8) are "before Tab".
    const view = await readTab(db, userId);
    expect(view.rows.filter((r) => r.row.beforeTab)).toHaveLength(2 * days.filter((d) => d < "2026-12-01").length);
    expect(bank.cursorsAsked.filter((c) => c === null)).toHaveLength(2);
  });

  test("E9 Plaid says your login expired: Reconnect shown, nothing lost, and back to syncing after", async () => {
    bank.add(lilia());
    await sync();
    bank.failNext(LOGIN_REQUIRED);
    expect(await sync()).toEqual({ status: "login_required" });
    const [item] = await withUser(db, userId, (tx) => tx.select({ syncError: s.plaidItems.syncError }).from(s.plaidItems));
    expect(item?.syncError).toBe(LOGIN_REQUIRED);
    expect(await rows()).toHaveLength(1);

    expect(await linkToken(deps, userId, itemId)).toBe("link-sandbox-update-fake");
    bank.add(plaidTxn({ id: "t-new", account: SAPPHIRE, amount: 5, name: "Coffee", date: "2026-12-21" }));
    expect(await reconnected(deps, userId, itemId)).toBe(true);
    const [after] = await withUser(db, userId, (tx) => tx.select({ syncError: s.plaidItems.syncError, syncErrorAt: s.plaidItems.syncErrorAt }).from(s.plaidItems));
    expect(after).toEqual({ syncError: null, syncErrorAt: null });
    expect(await rows()).toHaveLength(2);
  });

  const venmoItem = () => withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: VENMO_INSTITUTION, institutionName: "Venmo" }).where(eq(s.plaidItems.id, itemId)));
  const categoryOf = async (rowId: string) => {
    const { state } = await readTab(db, userId);
    const row = state.ledger.rows.find((r) => r.id === rowId)!;
    // As effectiveLabels reads it: a stored label (even with no category) wins over the bank's mapping.
    const labels = state.ledger.labels[rowId];
    const id = labels ? labels.categoryId : row.bankCategoryId;
    return state.categories.find((c) => c.id === id)?.name ?? null;
  };

  test("F5 a $1.75 Venmo instant transfer fee: its own row, under Fees, whatever Plaid's category says", async () => {
    await venmoItem();
    bank.add(
      plaidTxn({ id: "t-transfer", account: "acct-checking", amount: 200, name: "Instant transfer to Chase", date: "2026-12-23", category: "TRANSFER_OUT" }),
      // Plaid's sandbox files Venmo's fee under general services.
      plaidTxn({ id: "fee-instant", account: "acct-checking", amount: 1.75, name: "Instant transfer fee", date: "2026-12-23", category: "GENERAL_SERVICES" }),
    );
    await sync();
    expect((await rowOf("t-transfer")).amountCents).toBe(-20000);
    const fee = await rowOf("fee-instant");
    expect(fee).toMatchObject({ amountCents: -175, bankCategory: "BANK_FEES" });
    expect((fee.raw as { personal_finance_category: { primary: string } }).personal_finance_category.primary).toBe("GENERAL_SERVICES");
    expect(await categoryOf(fee.id)).toBe("Fees");
    expect(await categoryOf((await rowOf("t-transfer")).id)).toBeNull();
  });

  test("F5 you can still remap fees: your mapping stands on the next fee", async () => {
    await venmoItem();
    bank.add(plaidTxn({ id: "fee-1", account: "acct-checking", amount: 1.75, name: "Instant transfer fee", date: "2026-12-23", category: "GENERAL_SERVICES" }));
    await sync();
    const made = await change(db, userId, "user", { kind: "createCategory", name: "Venmo costs", parentId: null, color: "teal" });
    expect(made.ok).toBe(true);
    const mine = (await readTab(db, userId)).state.categories.find((c) => c.name === "Venmo costs")!;
    expect((await change(db, userId, "user", { kind: "mapBankCategory", name: "BANK_FEES", categoryId: mine.id })).ok).toBe(true);
    bank.add(plaidTxn({ id: "fee-2", account: "acct-checking", amount: 1.75, name: "Instant transfer fee", date: "2026-12-24", category: "GENERAL_SERVICES" }));
    await sync();
    expect(await categoryOf((await rowOf("fee-2")).id)).toBe("Venmo costs");
    // A remap is for rows to come; the fee already here keeps Fees (the write path's rule).
    expect(await categoryOf((await rowOf("fee-1")).id)).toBe("Fees");
  });

  test("F5 the fee rule is Venmo's only: a bank row named like it keeps Plaid's category", async () => {
    bank.add(plaidTxn({ id: "fee-bank", account: "acct-checking", amount: 1.75, name: "Instant transfer fee", date: "2026-12-23", category: "GENERAL_SERVICES" }));
    await sync();
    expect((await rowOf("fee-bank")).bankCategory).toBe("GENERAL_SERVICES");
  });

  test("E10 an amount that isn't whole cents never stalls the sync: kept as sent, out of every total, named for you", async () => {
    // The shape Plaid's dynamic sandbox user sends.
    bank.add(
      plaidTxn({ id: "t-odd", account: SAPPHIRE, amount: 37.474327, name: "Cleo AI", date: "2026-12-03" }),
      plaidTxn({ id: "t-fine", account: SAPPHIRE, amount: 12.65, name: "Spotify", date: "2026-12-03" }),
    );
    expect(await sync()).toMatchObject({ status: "ok", added: 2 });
    const odd = await rowOf("t-odd");
    expect(odd).toMatchObject({ amountCents: null, needsAttention: "amount isn't whole cents" });
    expect((odd.raw as { amount: number }).amount).toBe(37.474327);
    expect((await rowOf("t-fine")).amountCents).toBe(-1265);
    const [item] = await withUser(db, userId, (tx) => tx.select({ cursor: s.plaidItems.syncCursor }).from(s.plaidItems));
    expect(item?.cursor).toBe("cursor-2");
    const { state, totals } = await readTab(db, userId);
    expect(state.ledger.rows.map((r) => r.id)).toEqual([(await rowOf("t-fine")).id]);
    expect(JSON.stringify(totals)).not.toContain("3747");
    // The bank later sends it in whole cents: a new version that counts.
    bank.modify(plaidTxn({ id: "t-odd", account: SAPPHIRE, amount: 37.47, name: "Cleo AI", date: "2026-12-03" }));
    await sync();
    expect(await rowOf("t-odd", 2)).toMatchObject({ amountCents: -3747, needsAttention: null });
    expect((await readTab(db, userId)).state.ledger.rows).toHaveLength(2);
  });

  test("F2 connect through Plaid's window: the key is swapped on the server and stored encrypted; the reply never holds it", async () => {
    const connected = await connect(deps, userId, "public-sandbox-fake-0000");
    if (!("itemId" in connected)) throw new Error("refused as a duplicate");
    const made = connected.itemId;
    expect(JSON.stringify({ itemId: made })).not.toContain(bank.accessToken);
    const [stored] = await db.select().from(s.plaidItems).where(eq(s.plaidItems.id, made));
    expect(stored?.accessTokenEncrypted).toMatch(/^v1\./);
    expect(stored?.accessTokenEncrypted).not.toContain(bank.accessToken);
    expect(stored).toMatchObject({ institutionName: "Chase", userId });
    // The app's own role can't read it back.
    const refused = await withUser(db, userId, (tx) => tx.execute(sql`select access_token_encrypted from plaid_items`)).catch((e: Error & { cause?: Error }) => e.cause?.message ?? e.message);
    expect(refused).toMatch(/permission denied/);
  });

  test("F4 disconnect and keep history: Plaid access is revoked, the rows stay, the token is gone", async () => {
    bank.add(lilia());
    await sync();
    expect(await disconnect(deps, userId, itemId, "keep")).toBe(true);
    expect(bank.removedTokens).toEqual([bank.accessToken]);
    const [item] = await db.select().from(s.plaidItems).where(eq(s.plaidItems.id, itemId));
    expect(item?.accessTokenEncrypted).toBeNull();
    expect(item?.disconnectedAt).not.toBeNull();
    expect(await rows()).toHaveLength(1);
    expect(await sync()).toEqual({ status: "disconnected" });
  });

  test("F4 disconnect and delete history: Plaid access is revoked and its rows and labels leave Tab", async () => {
    bank.add(lilia(), plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "Whole Foods", date: "2026-12-08" }));
    await sync();
    bank.modify(plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 84.6, name: "Whole Foods", date: "2026-12-08" }));
    await sync();
    await split((await rowOf("t-wf", 2)).id);
    expect(await disconnect(deps, userId, itemId, "delete")).toBe(true);
    expect(bank.removedTokens).toHaveLength(1);
    expect(await rows()).toEqual([]);
    expect(await withUser(db, userId, (tx) => tx.select().from(s.shares))).toEqual([]);
    expect(await db.select().from(s.plaidItems).where(eq(s.plaidItems.id, itemId))).toEqual([]);
  });

  test("F4 delete history when a row on another bank login refunds one of its rows: the refund becomes Income, and the rest goes", async () => {
    bank.add(plaidTxn({ id: "t-charge", account: SAPPHIRE, amount: 50, name: "Uniqlo", date: "2026-12-05" }));
    await sync();
    // Another login (Venmo), with a refund of that charge.
    const refundId = await withUser(db, userId, async (tx) => {
      const [venmo] = await tx.insert(s.plaidItems).values({ userId, plaidItemId: `fake-venmo-${crypto.randomUUID()}`, accessTokenEncrypted: encryptToken("access-sandbox-other", KEY) }).returning({ id: s.plaidItems.id });
      const [acct] = await tx.insert(s.accounts).values({ userId, plaidItemId: venmo!.id, plaidAccountId: "acct-venmo", name: "Venmo", mask: null, type: "depository", currency: "USD" }).returning({ id: s.accounts.id });
      const [row] = await tx
        .insert(s.transactions)
        .values({ userId, accountId: acct!.id, provider: "plaid", providerTransactionId: "t-venmo-refund", amountCents: 5000, currency: "USD", postedDate: "2026-12-07", pending: false, merchant: "Uniqlo refund", raw: {} })
        .returning({ id: s.transactions.id });
      return row!.id;
    });
    expect((await change(db, userId, "user", { kind: "refund", rowId: refundId, of: (await rowOf("t-charge")).id })).ok).toBe(true);

    expect(await disconnect(deps, userId, itemId, "delete")).toBe(true);
    expect((await rows()).map((r) => r.providerTransactionId)).toEqual(["t-venmo-refund"]);
    expect((await readTab(db, userId)).state.ledger.labels[refundId]?.type).toBe("Income");
  });

  test("F4 a history kept at disconnect can be deleted later", async () => {
    bank.add(lilia());
    await sync();
    expect(await disconnect(deps, userId, itemId, "keep")).toBe(true);
    expect(await rows()).toHaveLength(1);
    expect(await disconnect(deps, userId, itemId, "delete")).toBe(true);
    expect(bank.removedTokens).toHaveLength(1); // revoked once, at the first disconnect
    expect(await rows()).toEqual([]);
  });

  test("F2 connecting a login Tab already has is refused, and the new access revoked: the same rows would count twice", async () => {
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: "ins_56", institutionName: "Chase" }).where(eq(s.plaidItems.id, itemId)));
    bank.add(lilia());
    await sync(); // Tab now has Chase Sapphire ··4821 on this login
    bank.accessToken = "access-sandbox-fake-second-login";
    expect(await connect(deps, userId, "public-sandbox-fake-again")).toEqual({ duplicate: "connected", name: "Chase" });
    expect(bank.removedTokens).toEqual(["access-sandbox-fake-second-login"]);
    expect(await db.select({ id: s.plaidItems.id }).from(s.plaidItems).where(eq(s.plaidItems.userId, userId))).toHaveLength(1);

    bank.accessToken = "access-sandbox-fake-00000000-0000-0000-0000-000000000000";
    await disconnect(deps, userId, itemId, "keep");
    bank.accessToken = "access-sandbox-fake-third-login";
    expect(await connect(deps, userId, "public-sandbox-fake-again")).toEqual({ duplicate: "kept", name: "Chase" });
  });

  test("F2 a login whose first sync failed is still known: connecting it again is refused", async () => {
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ disconnectedAt: new Date(), accessTokenEncrypted: null }).where(eq(s.plaidItems.id, itemId)));
    await withUser(db, userId, (tx) => tx.delete(s.accounts));
    bank.failNext("INTERNAL_SERVER_ERROR");
    const first = await connect(deps, userId, "public-sandbox-fake-first");
    expect(first).toHaveProperty("itemId");
    bank.accessToken = "access-sandbox-fake-second-login";
    expect(await connect(deps, userId, "public-sandbox-fake-again")).toEqual({ duplicate: "connected", name: "Chase" });
  });

  test("F4 nobody can disconnect, reconnect or delete another user's bank", async () => {
    bank.add(lilia());
    await sync();
    const [other] = await db.insert(s.users).values({ name: "Other", email: `other-${crypto.randomUUID()}@example.com` }).returning();
    expect(await disconnect(deps, other!.id, itemId, "delete")).toBe(false);
    expect(await reconnected(deps, other!.id, itemId)).toBe(false);
    expect(await linkToken(deps, other!.id, itemId)).toBeNull();
    const refused = await withUser(db, other!.id, (tx) => tx.execute(sql`select delete_plaid_item_history(${itemId}::uuid)`)).catch((e: Error & { cause?: Error }) => e.cause?.message ?? e.message);
    expect(refused).toMatch(/no such item/);
    expect(bank.removedTokens).toEqual([]);
    expect(await rows()).toHaveLength(1);
    const [item] = await db.select().from(s.plaidItems).where(and(eq(s.plaidItems.id, itemId)));
    expect(item?.accessTokenEncrypted).not.toBeNull();
  });
});
