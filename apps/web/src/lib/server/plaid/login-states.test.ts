import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { eq, isNull, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { TOKEN_UNREADABLE } from "@/lib/plaid/login-state";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";
import { LOGIN_REQUIRED } from "./api";
import { loginsFor } from "./accounts";
import { connect, disconnect, linkToken, markLoginRequired, reconnected, syncAll, syncNow } from "./items";
import { freshness } from "./status";
import { type SyncDeps, syncItem } from "./sync";

/**
 * A login's state end to end, against a real database and a fake Plaid bank
 * (L7–L11): a failure is kept on the login and read back the way a reload
 * reads it (loginsFor, freshness), it stays until a sync works, and
 * Disconnect works whatever Plaid or the token is like. Every id, name and
 * token is made up.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64"); // a fake test key
const OTHER_KEY = Buffer.alloc(32, 4).toString("base64"); // the key a token was saved with before PLAID_TOKEN_KEY changed

describe.skipIf(!serverUrl)("login states", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let bank: FakeBank;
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
    bank = new FakeBank().account("acct-sapphire", "Chase Sapphire", "4821", "credit", "credit card").account("acct-checking", "Chase Checking", "0193");
    deps = { db, plaid: bank, tokenKey: KEY };
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    itemId = await addLogin(userId, encryptToken(bank.accessToken, KEY));
    // Its accounts, as connecting saves them before the first sync.
    await withUser(db, userId, (tx) =>
      tx.insert(s.accounts).values([
        { userId, plaidItemId: itemId, plaidAccountId: "acct-checking", name: "Chase Checking", mask: "0193", type: "depository", subtype: "checking", currency: "USD" },
        { userId, plaidItemId: itemId, plaidAccountId: "acct-sapphire", name: "Chase Sapphire", mask: "4821", type: "credit", subtype: "credit card", currency: "USD" },
      ]),
    );
    logs = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(" ")));
    }
  });
  afterEach(() => {
    // Whatever went wrong, the logs hold codes and Tab's ids only: no token, no account number, no raw reply.
    const all = logs.join("\n");
    expect(all).not.toContain(bank.accessToken);
    expect(all).not.toMatch(/access-(sandbox|production)-|v1\.[\w-]{16}/);
    expect(all.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")).not.toMatch(/4821|0193/);
    vi.restoreAllMocks();
  });

  async function addLogin(user: string, token: string) {
    const [item] = await withUser(db, user, (tx) =>
      tx
        .insert(s.plaidItems)
        .values({ userId: user, plaidItemId: `fake-${crypto.randomUUID()}`, institutionName: "Chase", accessTokenEncrypted: token, connectedAt: new Date("2026-12-08T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id }),
    );
    return item!.id;
  }
  const coffee = (id: string) => plaidTxn({ id, account: "acct-checking", amount: 5, name: "Blue Bottle", date: "2026-12-20" });
  const sync = () => syncItem(deps, itemId);
  /** The state as a reload reads it. */
  const state = async () => (await loginsFor(db, userId)).find((l) => l.accounts.some((a) => a.name === "Chase Checking"))?.status;
  const stored = async () => (await db.select().from(s.plaidItems).where(eq(s.plaidItems.id, itemId)))[0]!;
  const rowCount = async () => (await withUser(db, userId, (tx) => tx.select({ id: s.transactions.id }).from(s.transactions))).length;
  const unreadable = () => withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ accessTokenEncrypted: encryptToken(bank.accessToken, OTHER_KEY) }).where(eq(s.plaidItems.id, itemId)));

  test("L13 Accounts reads each login once, under its bank's name, with its accounts, and Sync now reads just the one it asked", async () => {
    const venmo = await withUser(db, userId, async (tx) => {
      const [item] = await tx
        .insert(s.plaidItems)
        .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionName: "Venmo", accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-12-09T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id });
      await tx.insert(s.accounts).values({ userId, plaidItemId: item!.id, plaidAccountId: "acct-venmo", name: "Venmo", mask: "4442", type: "depository", subtype: "checking", currency: "USD" });
      return item!.id;
    });
    bank.add(coffee("t-1"));
    await sync();
    bank.failNext("INTERNAL_SERVER_ERROR");
    await expect(sync()).rejects.toThrow();

    const logins = await loginsFor(db, userId);
    // One state per login (Chase's failure once, not on each account), in the order they were connected.
    expect(logins.map((l) => ({ itemId: l.itemId, bank: l.bank, kind: l.status.kind, accounts: l.accounts.map((a) => [a.name, a.payments]) }))).toEqual([
      { itemId, bank: "Chase", kind: "failed", accounts: [["Chase Checking", 1], ["Chase Sapphire", 0]] },
      { itemId: venmo, bank: "Venmo", kind: "pulling", accounts: [["Venmo", 0]] },
    ]);
    expect(await loginsFor(db, userId, new Date(), venmo)).toEqual([logins[1]]);
    // Its year is the one at the moment it's read for: a sync in that same year is written without it, one from another year with it.
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ lastSyncedAt: new Date("2025-05-30T09:14:00-04:00") }).where(eq(s.plaidItems.id, venmo)));
    expect((await loginsFor(db, userId, new Date("2025-06-01T12:00:00-04:00"), venmo))[0]?.lastSynced).toBe("May 30, 9:14 AM");
    expect((await loginsFor(db, userId, new Date("2026-06-01T12:00:00-04:00"), venmo))[0]?.lastSynced).toBe("May 30, 2025, 9:14 AM");
    // Named by its bank; a second login at the same bank (even one that looks the same, Venmo) is numbered, so no two share a name.
    expect(logins.map((l) => l.name)).toEqual(["Chase", "Venmo"]);
    const more = async (institutionName: string, account: string, mask: string, day: number) =>
      withUser(db, userId, async (tx) => {
        const [item] = await tx
          .insert(s.plaidItems)
          .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionName, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date(`2026-12-${day}T12:00:00-05:00`) })
          .returning({ id: s.plaidItems.id });
        await tx.insert(s.accounts).values({ userId, plaidItemId: item!.id, plaidAccountId: `acct-${mask}`, name: account, mask, type: "depository", subtype: "checking", currency: "USD" });
        return item!.id;
      });
    await more("Chase", "Business Checking", "7777", 10);
    const venmo2 = await more("Venmo", "Venmo", "5555", 11);
    const named = await loginsFor(db, userId);
    expect(named.map((l) => l.name)).toEqual(["Chase", "Venmo", "Chase 2", "Venmo 2"]);
    // Sync now's read of one login names it as its card does.
    expect((await loginsFor(db, userId, new Date(), venmo2))[0]?.name).toBe("Venmo 2");
    // Someone else's login is never read.
    const [other] = await db.insert(s.users).values({ name: "Other", email: `other-${crypto.randomUUID()}@example.com` }).returning();
    expect(await loginsFor(db, other!.id, new Date(), itemId)).toEqual([]);
  });

  test("L7 a failed sync shows failed after a reload, on Accounts and Home, until a later sync works", async () => {
    bank.add(coffee("t-1"));
    await sync();
    expect(await state()).toEqual({ kind: "ok", upToDate: true });

    bank.add(coffee("t-2")).failNext("INTERNAL_SERVER_ERROR");
    await expect(sync()).rejects.toThrow();
    const failed = await state();
    expect(failed).toMatchObject({ kind: "failed", retrying: true, why: "Plaid had a problem on its side. Tab tries again on its own." });
    expect(failed).toHaveProperty("tried", expect.stringMatching(/^[A-Z][a-z]{2} \d+, \d+:\d\d [AP]M$/));
    expect(JSON.stringify(failed)).not.toContain("INTERNAL_SERVER_ERROR");
    expect((await freshness(db, userId)).trouble).toEqual([{ institution: "Chase", kind: "failed", retrying: true }]);
    // Still there on the next read, and the next: nothing but a sync clears it.
    expect(await state()).toEqual(failed);
    expect(await stored()).toMatchObject({ syncError: "INTERNAL_SERVER_ERROR", syncErrorAt: expect.any(Date), syncingSince: null });

    expect(await sync()).toMatchObject({ status: "ok", added: 1 });
    expect(await state()).toEqual({ kind: "ok", upToDate: true });
    expect((await freshness(db, userId)).trouble).toEqual([]);
    expect(await stored()).toMatchObject({ syncError: null, syncErrorAt: null, syncingSince: null });
  });

  test("L7 Plaid down or slow: kept as temporary, and Sync now says Tab tries again", async () => {
    bank.down = "TIMEOUT";
    expect(await syncNow(deps, userId, itemId)).toEqual({ status: "failed", retrying: true });
    expect(await state()).toMatchObject({ kind: "failed", retrying: true, why: "Tab couldn't reach Plaid. It tries again on its own." });
    bank.down = null;
    expect(await syncNow(deps, userId, itemId, new Date(Date.now() + 61_000))).toEqual({ status: "ok", added: 0 });
    expect(await state()).toEqual({ kind: "ok", upToDate: true });
  });

  test("L11 checking now while a sync runs, then the result", async () => {
    await sync();
    let during: unknown;
    const pull = bank.syncTransactions.bind(bank);
    bank.syncTransactions = async (token, cursor) => {
      during ??= await state();
      return pull(token, cursor);
    };
    await sync();
    expect(during).toEqual({ kind: "syncing" });
    expect(await state()).toEqual({ kind: "ok", upToDate: true });
  });

  test("L8 the bank needs your sign-in: Reconnect, left alone by the daily sync, cleared by the sync after you sign in", async () => {
    await markLoginRequired(deps, { id: itemId, userId });
    expect(await state()).toMatchObject({ kind: "signInAgain" });
    expect((await freshness(db, userId)).trouble).toEqual([{ institution: "Chase", kind: "signInAgain", retrying: false }]);
    expect((await syncAll(deps)).runs.map((r) => r.item)).not.toContain(itemId);
    // A sync that still finds it expired keeps it so.
    bank.failNext(LOGIN_REQUIRED);
    expect(await sync()).toEqual({ status: "login_required" });
    expect(await state()).toMatchObject({ kind: "signInAgain" });
    // Plaid's window in update mode, then the sync that follows.
    expect(await linkToken(deps, userId, itemId)).toBe("link-sandbox-update-fake");
    bank.add(coffee("t-1"));
    expect(await reconnected(deps, userId, itemId)).toBe(true);
    expect(await state()).toEqual({ kind: "ok", upToDate: true });
    expect(await rowCount()).toBe(1);
  });

  test("L8 another sign-in error (a locked login) is Reconnect too, with what to do first", async () => {
    bank.failNext("ITEM_LOCKED");
    expect(await sync()).toEqual({ status: "login_required" });
    expect(await state()).toMatchObject({ kind: "signInAgain", why: "Chase locked this login after too many tries. Unlock it at Chase, then reconnect." });
  });

  test("L9 a token Tab can't read: shown plainly as permanent, never 'try again', and the daily sync leaves it", async () => {
    await unreadable();
    await expect(sync()).rejects.toThrow("can't be read");
    expect(await state()).toMatchObject({ kind: "failed", retrying: false, why: "Tab can't read its saved access to this login any more. Disconnect it, then connect the bank again." });
    expect(await syncNow(deps, userId, itemId)).toEqual({ status: "failed", retrying: false });
    // Plaid was never asked: there was nothing to ask it with.
    expect(bank.cursorsAsked).toEqual([]);
    expect((await freshness(db, userId)).trouble).toEqual([{ institution: "Chase", kind: "failed", retrying: false }]);
    expect((await syncAll(deps)).runs.map((r) => r.item)).not.toContain(itemId);
    // Plaid's window can't reopen it either: said so, and kept on the login.
    expect(await linkToken(deps, userId, itemId)).toBe("unreadable");
    expect((await stored()).syncError).toBe(TOKEN_UNREADABLE);
  });

  test("L9 a login Plaid no longer has is permanent too", async () => {
    bank.failNext("ITEM_NOT_FOUND");
    await expect(sync()).rejects.toThrow();
    expect(await state()).toMatchObject({ kind: "failed", retrying: false, why: "Plaid no longer has this login. Disconnect it, then connect the bank again." });
  });

  test("L7 L9 the daily sync tries again what a retry can fix, and only that", async () => {
    const [temporary, needsYou, lost] = await Promise.all([
      addLogin(userId, encryptToken(bank.accessToken, KEY)),
      addLogin(userId, encryptToken(bank.accessToken, KEY)),
      addLogin(userId, encryptToken(bank.accessToken, OTHER_KEY)),
    ]);
    const set = (id: string, code: string) => withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ syncError: code, syncErrorAt: new Date() }).where(eq(s.plaidItems.id, id)));
    await set(temporary, "INTERNAL_SERVER_ERROR");
    await set(needsYou, LOGIN_REQUIRED);
    await set(lost, TOKEN_UNREADABLE);
    const tried = (await syncAll(deps)).runs.map((r) => r.item);
    expect(tried).toEqual(expect.arrayContaining([itemId, temporary]));
    expect(tried).not.toContain(needsYou);
    expect(tried).not.toContain(lost);
  });

  test("L10 disconnect works with a token Tab can't read: the token goes, the history stays, nothing to try again", async () => {
    bank.add(coffee("t-1"));
    await sync();
    await unreadable();
    await expect(sync()).rejects.toThrow();
    expect(await disconnect(deps, userId, itemId, "keep")).toBe(true);
    const item = await stored();
    expect(item).toMatchObject({ accessTokenEncrypted: null, disconnectedAt: expect.any(Date), syncError: null, syncErrorAt: null });
    expect(await state()).toEqual({ kind: "disconnected" });
    expect((await freshness(db, userId)).trouble).toEqual([]);
    expect(await rowCount()).toBe(1);
    // Plaid's part was best effort: logged with Tab's code, never thrown.
    expect(logs.join("\n")).toContain(`"event":"item.revoke_failed","item":"${itemId}","code":"${TOKEN_UNREADABLE}"`);
  });

  const owed = () => db.select().from(s.plaidRevokesOwed).where(eq(s.plaidRevokesOwed.itemId, itemId));

  test("L10 disconnect works with Plaid down, keeping or deleting the history; the revoke is owed and the daily sync gives it up at Plaid", async () => {
    bank.add(coffee("t-1"));
    await sync();
    const token = (await stored()).accessTokenEncrypted;
    bank.down = "INTERNAL_SERVER_ERROR";
    expect(await disconnect(deps, userId, itemId, "keep")).toBe(true);
    expect(await state()).toEqual({ kind: "disconnected" });
    expect(await rowCount()).toBe(1);
    expect(logs.join("\n")).toContain(`"event":"item.revoke_owed","item":"${itemId}","code":"INTERNAL_SERVER_ERROR"`);
    // The login no longer has its token; the revoke owed keeps it (encrypted, owner only), even once the history is deleted.
    expect(await owed()).toEqual([expect.objectContaining({ accessTokenEncrypted: token, lastError: "INTERNAL_SERVER_ERROR" })]);
    expect(await disconnect(deps, userId, itemId, "delete")).toBe(true);
    expect(await rowCount()).toBe(0);
    expect(bank.removedTokens).toEqual([]);

    // Still down at the daily sync: still owed, with the latest try.
    bank.down = "TIMEOUT";
    expect((await syncAll(deps)).revokesOwed).toBeGreaterThanOrEqual(1);
    expect(await owed()).toEqual([expect.objectContaining({ lastError: "TIMEOUT" })]);
    // Plaid's back: the next daily sync gives it up there, and forgets the token.
    bank.down = null;
    await syncAll(deps);
    expect(bank.removedTokens).toEqual([bank.accessToken]);
    expect(await owed()).toEqual([]);
  });

  test("L10 a revoke owed that can't be saved changes nothing: the login keeps its token, and Disconnect can be pressed again", async () => {
    const token = (await stored()).accessTokenEncrypted;
    bank.down = "INTERNAL_SERVER_ERROR";
    // The revoke owed can't be saved (at the database, after the login's own update would have gone through).
    await db.execute(sql`alter table plaid_revokes_owed add constraint owed_fails check (false) not valid`);
    try {
      await expect(disconnect(deps, userId, itemId, "keep")).rejects.toThrow();
    } finally {
      await db.execute(sql`alter table plaid_revokes_owed drop constraint owed_fails`);
    }
    expect(await stored()).toMatchObject({ accessTokenEncrypted: token, disconnectedAt: null });
    expect(await owed()).toEqual([]);
    expect(logs.join("\n")).not.toContain("item.revoke_owed");
    // Pressed again: this time it goes through, and the revoke is owed.
    expect(await disconnect(deps, userId, itemId, "keep")).toBe(true);
    expect(await owed()).toEqual([expect.objectContaining({ accessTokenEncrypted: token })]);
    expect(await state()).toEqual({ kind: "disconnected" });
  });

  test("L10 a token Tab can't read owes nothing: no retry could ever revoke it", async () => {
    await unreadable();
    expect(await disconnect(deps, userId, itemId, "keep")).toBe(true);
    expect(await owed()).toEqual([]);
  });

  test("F2 L10 a second connection Tab refuses while Plaid is down: the new access is owed a revoke too, never left live", async () => {
    await withUser(db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: "ins_56" }).where(eq(s.plaidItems.id, itemId)));
    bank.accessToken = "access-sandbox-fake-second-login";
    bank.down = "INTERNAL_SERVER_ERROR";
    expect(await connect(deps, userId, "public-sandbox-fake-again")).toEqual({ duplicate: "connected", name: "Chase" });
    const [refused] = await db.select().from(s.plaidRevokesOwed).where(isNull(s.plaidRevokesOwed.itemId));
    expect(refused?.accessTokenEncrypted).toMatch(/^v1\./);
    expect(refused?.accessTokenEncrypted).not.toContain(bank.accessToken);
    bank.down = null;
    await syncAll(deps);
    expect(bank.removedTokens).toContain("access-sandbox-fake-second-login");
    expect(await db.select().from(s.plaidRevokesOwed).where(isNull(s.plaidRevokesOwed.itemId))).toEqual([]);
  });

  test("L10 a login Plaid already removed disconnects quietly", async () => {
    bank.accessToken = "access-sandbox-fake-replaced";
    expect(await disconnect(deps, userId, itemId, "keep")).toBe(true);
    expect(await state()).toEqual({ kind: "disconnected" });
    expect(logs.join("\n")).not.toContain("revoke_failed");
  });

  test("L10 a failure can't land on a login you disconnected meanwhile", async () => {
    const pull = bank.syncTransactions.bind(bank);
    bank.syncTransactions = async (token, cursor) => {
      await disconnect(deps, userId, itemId, "keep");
      bank.down = "INTERNAL_SERVER_ERROR";
      return pull(token, cursor);
    };
    await expect(sync()).rejects.toThrow();
    expect(await stored()).toMatchObject({ disconnectedAt: expect.any(Date), syncError: null, syncErrorAt: null });
  });
});
