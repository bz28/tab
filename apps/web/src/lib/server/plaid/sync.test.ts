import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { FakeBank, plaidTxn } from "@/test/fake-plaid";
import { LOGIN_REQUIRED, MUTATION_DURING_PAGINATION } from "./api";
import type { CarryLabels } from "./carry";
import { connect, disconnect, linkToken, reconnected } from "./items";
import { flaggedLinks, pendingToPick, pickPending } from "./questions";
import { type SyncDeps, syncItem } from "./sync";

/**
 * The sync against a real database and a fake Plaid bank: pending rows
 * posting, bank edits, removals, paging, expired logins, connecting and
 * disconnecting. Every id, name and token is made up.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64"); // a fake test key
const SAPPHIRE = "acct-sapphire";

describe.skipIf(!serverUrl)("sync", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let bank: FakeBank;
  let moves: { fromRowId: string; toRowId: string }[];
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
    moves = [];
    const carry: CarryLabels = async (_tx, move) => void moves.push({ fromRowId: move.fromRowId, toRowId: move.toRowId });
    deps = { db, plaid: bank, tokenKey: KEY, carry };
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    const [item] = await withUser(db, userId, (tx) =>
      tx
        .insert(s.plaidItems)
        .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-12-01T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id }),
    );
    itemId = item!.id;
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
    expect(all).not.toMatch(/4821|0193/);
    expect(all).not.toContain("acct-");
    expect(all).not.toMatch(/"(t|p|pend|post|fee|row)-[\w-]+"/);
    vi.restoreAllMocks();
  });

  const rows = () =>
    withUser(db, userId, (tx) => tx.select().from(s.transactions).orderBy(s.transactions.providerTransactionId, s.transactions.version));
  const rowOf = async (providerId: string, version = 1) => (await rows()).find((r) => r.providerTransactionId === providerId && r.version === version)!;
  /** Puts a label on a row (a share that's all yours), as the write path would. */
  const label = (rowId: string, amountCents: number) => withUser(db, userId, (tx) => tx.insert(s.shares).values({ userId, transactionId: rowId, personId: null, amountCents }));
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

  test("E2 pending $40 posts as $48 and the bank names the pending row: labels carry over", async () => {
    bank.add(lilia());
    await sync();
    const pending = await rowOf("pend-lilia");
    await label(pending.id, -4000);

    bank.remove("pend-lilia").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-20", authorizedDate: "2026-12-18", pendingId: "pend-lilia" }));
    expect(await sync()).toMatchObject({ removed: 1, added: 1, carried: 1 });
    const posted = await rowOf("post-lilia");
    expect(moves).toEqual([{ fromRowId: pending.id, toRowId: posted.id }]);
    expect((await rowOf("pend-lilia")).removed).toBe(true);
    expect(posted).toMatchObject({ amountCents: -4800, pending: false, pendingTransactionId: "pend-lilia" });
  });

  test("E3 the bank doesn't name the pending row: the rule finds the one match and labels carry over", async () => {
    bank.add(lilia(), plaidTxn({ id: "pend-other", account: SAPPHIRE, amount: 40, name: "Joe's Pizza", date: "2026-12-18", pending: true }));
    await sync();
    const pending = await rowOf("pend-lilia");
    await label(pending.id, -4000);
    await label((await rowOf("pend-other")).id, -4000);

    bank.remove("pend-lilia").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 48, name: "LILIA ", date: "2026-12-20", authorizedDate: "2026-12-19" }));
    await sync();
    expect(moves).toEqual([{ fromRowId: pending.id, toRowId: (await rowOf("post-lilia")).id }]);
  });

  test("E3 the rule's limits: more than 35% more, over 5 days, another account or merchant don't match", async () => {
    bank.add(lilia());
    await sync();
    await label((await rowOf("pend-lilia")).id, -4000);
    bank.remove("pend-lilia").add(
      plaidTxn({ id: "post-tip-too-big", account: SAPPHIRE, amount: 54.01, name: "Lilia", date: "2026-12-20" }),
      plaidTxn({ id: "post-too-late", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-24" }),
      plaidTxn({ id: "post-other-account", account: "acct-checking", amount: 48, name: "Lilia", date: "2026-12-20" }),
      plaidTxn({ id: "post-other-merchant", account: SAPPHIRE, amount: 48, name: "Carbone", date: "2026-12-20" }),
    );
    await sync();
    expect(moves).toEqual([]);
  });

  test("E4 two pending rows could match: nothing moves, you pick, then the labels move", async () => {
    bank.add(lilia(), lilia({ id: "pend-lilia-2", amount: 42 }));
    await sync();
    const [first, second] = [await rowOf("pend-lilia"), await rowOf("pend-lilia-2")];
    await label(first.id, -4000);
    await label(second.id, -4200);

    bank.remove("pend-lilia", "pend-lilia-2").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 48, name: "Lilia", date: "2026-12-20" }));
    expect(await sync()).toMatchObject({ carried: 0 });
    expect(moves).toEqual([]);
    const posted = await rowOf("post-lilia");
    const open = await withUser(db, userId, (tx) => pendingToPick(tx));
    expect(open).toEqual([{ postedRowId: posted.id, pendingRowIds: expect.arrayContaining([first.id, second.id]) }]);

    const carry: CarryLabels = async (_tx, move) => void moves.push({ fromRowId: move.fromRowId, toRowId: move.toRowId });
    const notAChoice = await withUser(db, userId, (tx) => pickPending(tx, userId, { postedRowId: posted.id, pendingRowId: posted.id }, carry));
    expect(notAChoice).toBe(false);
    expect(await withUser(db, userId, (tx) => pickPending(tx, userId, { postedRowId: posted.id, pendingRowId: second.id }, carry))).toBe(true);
    expect(moves).toEqual([{ fromRowId: second.id, toRowId: posted.id }]);
  });

  test("E5 custom split, tip added: the labels go through the same carry, where the ledger spreads the tip and flags it", async () => {
    // The tip's spread (in proportion, to confirm) is the ledger's carryOver, tested in packages/ledger (E5).
    bank.add(lilia());
    await sync();
    const pending = await rowOf("pend-lilia");
    await label(pending.id, -4000);
    bank.remove("pend-lilia").add(plaidTxn({ id: "post-lilia", account: SAPPHIRE, amount: 50, name: "Lilia", date: "2026-12-20", pendingId: "pend-lilia" }));
    await sync();
    expect(moves).toEqual([{ fromRowId: pending.id, toRowId: (await rowOf("post-lilia")).id }]);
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
    expect(await withUser(db, userId, flaggedLinks)).toEqual([]);

    bank.remove("pend-lilia");
    await sync();
    expect((await rowOf("pend-lilia")).removed).toBe(true);
    expect(moves).toEqual([]);
    expect(await withUser(db, userId, flaggedLinks)).toEqual([{ linkId: link.id }]);
  });

  test("E7 the bank renames a merchant or changes its category: your labels stay, the bank's version is kept underneath", async () => {
    const v1 = plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "WHOLEFDS #123", date: "2026-12-08", category: "GENERAL_MERCHANDISE" });
    bank.add(v1);
    await sync();
    const old = await rowOf("t-wf");
    await label(old.id, -8640);

    bank.modify(plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "Whole Foods", date: "2026-12-08", category: "FOOD_AND_DRINK" }));
    expect(await sync()).toMatchObject({ modified: 1, carried: 1 });
    const [kept, next] = [await rowOf("t-wf", 1), await rowOf("t-wf", 2)];
    expect(kept).toMatchObject({ merchant: "WHOLEFDS #123", supersededById: next.id, raw: v1 });
    expect(next).toMatchObject({ merchant: "Whole Foods", supersededById: null, removed: false });
    expect(moves).toEqual([{ fromRowId: old.id, toRowId: next.id }]);

    // The same edit again is no edit.
    bank.modify(plaidTxn({ id: "t-wf", account: SAPPHIRE, amount: 86.4, name: "Whole Foods", date: "2026-12-08", category: "FOOD_AND_DRINK" }));
    expect(await sync()).toMatchObject({ modified: 0, unchanged: 1 });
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
    // Rows dated before the day you connected (Dec 1, 2026) are "before Tab".
    expect(all.filter((r) => r.beforeTab)).toHaveLength(2 * days.filter((d) => d < "2026-12-01").length);
    expect(bank.cursorsAsked.filter((c) => c === null)).toHaveLength(2);
  });

  test("E9 Plaid says your login expired: Reconnect shown, nothing lost, and back to syncing after", async () => {
    bank.add(lilia());
    await sync();
    bank.failNext(LOGIN_REQUIRED);
    expect(await sync()).toEqual({ status: "login_required" });
    const [item] = await withUser(db, userId, (tx) => tx.select({ status: s.plaidItems.status }).from(s.plaidItems));
    expect(item?.status).toBe("login_required");
    expect(await rows()).toHaveLength(1);

    expect(await linkToken(deps, userId, itemId)).toBe("link-sandbox-update-fake");
    bank.add(plaidTxn({ id: "t-new", account: SAPPHIRE, amount: 5, name: "Coffee", date: "2026-12-21" }));
    expect(await reconnected(deps, userId, itemId)).toBe(true);
    const [after] = await withUser(db, userId, (tx) => tx.select({ status: s.plaidItems.status }).from(s.plaidItems));
    expect(after?.status).toBe("ok");
    expect(await rows()).toHaveLength(2);
  });

  test("F5 a $1.75 Venmo instant transfer fee: its own row, in Plaid's fees category (Fees)", async () => {
    bank.add(
      plaidTxn({ id: "t-transfer", account: "acct-checking", amount: 200, name: "Instant transfer to Chase", date: "2026-12-23", category: "TRANSFER_OUT" }),
      plaidTxn({ id: "fee-instant", account: "acct-checking", amount: 1.75, name: "Instant transfer fee", date: "2026-12-23", category: "BANK_FEES" }),
    );
    await sync();
    expect((await rowOf("t-transfer")).amountCents).toBe(-20000);
    const fee = await rowOf("fee-instant");
    expect(fee.amountCents).toBe(-175);
    expect((fee.raw as { personal_finance_category: { primary: string } }).personal_finance_category.primary).toBe("BANK_FEES");
  });

  test("F2 connect through Plaid's window: the key is swapped on the server and stored encrypted; the reply never holds it", async () => {
    const { itemId: made } = await connect(deps, userId, "public-sandbox-fake-0000");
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
    await label((await rowOf("t-wf", 2)).id, -8460);
    expect(await disconnect(deps, userId, itemId, "delete")).toBe(true);
    expect(bank.removedTokens).toHaveLength(1);
    expect(await rows()).toEqual([]);
    expect(await withUser(db, userId, (tx) => tx.select().from(s.shares))).toEqual([]);
    expect(await db.select().from(s.plaidItems).where(eq(s.plaidItems.id, itemId))).toEqual([]);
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
