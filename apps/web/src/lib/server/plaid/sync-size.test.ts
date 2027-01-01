import { encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";

import { history } from "@/lib/server/labels/write-path";
import { bigBanks } from "@/test/big-history";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";
import { PlaidApiError, type PlaidApi } from "./api";
import { syncAll } from "./items";
import { VENMO_INSTITUTION } from "./kind";
import { type SyncDeps, syncItem } from "./sync";

/**
 * The sync at a real user's size (Dec 30: the daily sync timed out in
 * production at 300 seconds, right after Tab learned which login is Venmo and
 * had a year of Venmo rows to pair). About 3,150 rows on 6 accounts and 2
 * logins, made up (`big-history.ts`). A sync's work must grow with what Plaid
 * sends, never with the history behind it: the same number of database round
 * trips at one year as at two, however many pairs it makes.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 7).toString("base64"); // a fake test key

/** Plaid for several logins: each call goes to the fake bank whose access token it carries. */
function banksByToken(...banks: FakeBank[]): PlaidApi {
  const bank = (token: string) => {
    const found = banks.find((b) => b.accessToken === token);
    if (!found) throw new PlaidApiError("INVALID_ACCESS_TOKEN");
    return found;
  };
  return {
    createLinkToken: async () => "link-sandbox-fake",
    exchangePublicToken: async () => {
      throw new PlaidApiError("INVALID_PUBLIC_TOKEN");
    },
    institution: async (token) => bank(token).institution(),
    accounts: async (token) => bank(token).accounts(token),
    syncTransactions: (token, cursor) => bank(token).syncTransactions(token, cursor),
    removeItem: (token) => bank(token).removeItem(token),
    webhookKey: async () => {
      throw new PlaidApiError("INVALID_WEBHOOK_VERIFICATION_KEY_ID");
    },
  };
}

/** A fresh database with one made-up user and their two logins at `days` of history, synced as production was before Tab knew Venmo. */
async function userWithHistory(days: number) {
  const t = await createTestDatabase(serverUrl ?? "");
  const { bank, venmo, history: made } = bigBanks(days);
  const [user] = await t.db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
  const userId = user!.id;
  const login = async (b: FakeBank, institutionId: string | null, name: string) =>
    (await withUser(t.db, userId, (tx) =>
      tx
        .insert(s.plaidItems)
        .values({ userId, plaidItemId: b.plaidItemId, institutionId, institutionName: name, accessTokenEncrypted: encryptToken(b.accessToken, KEY), connectedAt: new Date("2026-12-08T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id }),
    ))[0]!.id;
  const chaseItem = await login(bank, "ins_56", "Chase");
  // As production was: Venmo's login stored, but read as checking, so none of its rows paired.
  const venmoItem = await login(venmo, null, "Venmo");
  const deps: SyncDeps = { db: t.db, plaid: banksByToken(bank, venmo), tokenKey: KEY };
  await syncItem(deps, chaseItem);
  await syncItem(deps, venmoItem);
  await withUser(t.db, userId, (tx) => tx.update(s.plaidItems).set({ institutionId: VENMO_INSTITUTION }).where(eq(s.plaidItems.id, venmoItem)));
  const rows = made.bank.length + made.venmo.length;
  return { ...t, deps, userId, chaseItem, venmoItem, bank, venmo, made, rows };
}

/** How long `f` takes and how many statements it sends. */
async function measure<T>(queries: () => number, f: () => Promise<T>) {
  const q = queries();
  const start = performance.now();
  const result = await f();
  return { result, ms: performance.now() - start, queries: queries() - q };
}

/** A few new rows, as a Plaid ping brings: a Venmo payment funded from the bank (a pair to make) and a coffee. */
function aPing(u: Awaited<ReturnType<typeof userWithHistory>>) {
  u.venmo.add(plaidTxn({ id: "ping-v", account: "big-venmo", amount: 42.5, name: "Sam Park", date: "2026-12-29", category: "TRANSFER_OUT" }));
  u.bank.add(
    plaidTxn({ id: "ping-c", account: "big-checking", amount: 42.5, name: "Venmo", date: "2026-12-30", category: "TRANSFER_OUT" }),
    plaidTxn({ id: "ping-coffee", account: "big-card-a", amount: 6.45, name: "Starbucks", date: "2026-12-30", category: "FOOD_AND_DRINK" }),
  );
}

describe.skipIf(!serverUrl)("the sync at a real user's size", () => {
  test("E11 the daily sync of 3,150 rows on 2 logins pairs a year of Venmo in well under 10 seconds, in as many queries as at half the history", { timeout: 180_000 }, async () => {
    const half = await userWithHistory(365);
    const full = await userWithHistory(730);
    try {
      expect(full.rows).toBeGreaterThanOrEqual(3100);
      expect(full.made.venmoPairs).toBeGreaterThan(200);

      const daily = async (u: typeof full) => measure(u.queries, () => syncAll(u.deps));
      const halfDaily = await daily(half);
      const fullDaily = await daily(full);
      // Every Venmo pair the old reading missed is made, through the write path, one history entry each.
      expect(fullDaily.result).toMatchObject({ logins: 2, ok: 2, failed: 0, paired: full.made.venmoPairs });
      const sameMoney = (await history(full.db, full.userId)).filter((e) => e.what === "Same money");
      expect(sameMoney).toHaveLength(full.made.venmoPairs + full.made.cardPairs + full.made.ownPairs);
      expect(new Set(sameMoney.map((e) => e.who))).toEqual(new Set(["sync"]));
      // Twice the history and twice the pairs: the same round trips.
      expect(halfDaily.result.paired).toBeLessThan(fullDaily.result.paired);
      expect(fullDaily.queries).toBe(halfDaily.queries);
      expect(fullDaily.ms).toBeLessThan(10_000);

      // A Plaid ping with a few new rows: the same round trips at either size too.
      aPing(half);
      aPing(full);
      const ping = async (u: typeof full) => measure(u.queries, async () => [await syncItem(u.deps, u.venmoItem), await syncItem(u.deps, u.chaseItem)]);
      const halfPing = await ping(half);
      const fullPing = await ping(full);
      expect(fullPing.result.map((r) => r.status === "ok" && r.added)).toEqual([1, 2]);
      expect(fullPing.result[1]).toMatchObject({ paired: 1 });
      expect(fullPing.queries).toBe(halfPing.queries);
      expect(fullPing.ms).toBeLessThan(10_000);

      // And the next daily sync changes nothing (E1).
      expect((await syncAll(full.deps)).paired).toBe(0);
      process.stderr.write(
        `E11 sizes: ${half.rows} rows: daily ${Math.round(halfDaily.ms)} ms, ${halfDaily.queries} queries; ${full.rows} rows: daily ${Math.round(fullDaily.ms)} ms, ${fullDaily.queries} queries, ping ${Math.round(fullPing.ms)} ms, ${fullPing.queries} queries\n`,
      );
    } finally {
      await half.drop();
      await full.drop();
    }
  });

  test("E13 one login failing in the daily sync doesn't stop the other: its error is kept, and the run says which", { timeout: 180_000 }, async () => {
    const u = await userWithHistory(60);
    try {
      aPing(u);
      u.bank.failNext("INTERNAL_SERVER_ERROR");
      const run = await syncAll(u.deps);
      expect(run).toMatchObject({ logins: 2, ok: 1, failed: 1 });
      expect(run.runs).toEqual(
        expect.arrayContaining([
          { item: u.chaseItem, status: "failed", code: "INTERNAL_SERVER_ERROR" },
          expect.objectContaining({ item: u.venmoItem, status: "ok", added: 1 }),
        ]),
      );
      const items = await u.db.select({ id: s.plaidItems.id, syncError: s.plaidItems.syncError }).from(s.plaidItems);
      expect(Object.fromEntries(items.map((i) => [i.id, i.syncError]))).toEqual({ [u.chaseItem]: "INTERNAL_SERVER_ERROR", [u.venmoItem]: null });
      // The next run picks the failed login up, and pairs its row with the Venmo one that arrived without it.
      const next = await syncAll(u.deps);
      expect(next).toMatchObject({ ok: 2, failed: 0, added: 2, paired: 1 });
    } finally {
      await u.drop();
    }
  });
});
