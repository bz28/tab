import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { rows as decemberRows } from "@tab/fixtures";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { readTab } from "@/lib/server/labels/read";
import { sandboxRows } from "@/test/sandbox-december";
import type { PlaidApi, SyncPage } from "./api";
import recorded from "./recorded/december.json";
import { syncItem } from "./sync";

/**
 * The made-up December as Plaid's sandbox really sent it (recorded by
 * `pnpm --filter @tab/web plaid:december`), through the real sync, with no
 * network: every story row lands exactly once, signed and dated right.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 5).toString("base64"); // a fake test key

/** Plays one bank's recorded pages back, a page per cursor, as Plaid would. */
function replay(pages: SyncPage[]): PlaidApi {
  const byCursor = new Map<string | null, SyncPage>(pages.map((p, i) => [i === 0 ? null : (pages[i - 1]?.next_cursor ?? null), p]));
  const empty = (cursor: string): SyncPage => ({ added: [], modified: [], removed: [], accounts: pages[0]?.accounts ?? [], next_cursor: cursor, has_more: false });
  const fail = () => Promise.reject(new Error("not recorded"));
  return {
    syncTransactions: async (_token, cursor) => byCursor.get(cursor) ?? empty(cursor ?? ""),
    accounts: fail,
    createLinkToken: fail,
    exchangePublicToken: fail,
    institution: fail,
    removeItem: fail,
    webhookKey: fail,
  };
}

describe.skipIf(!serverUrl)("the made-up December, as Plaid's sandbox sent it", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let userId: string;

  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
    const [user] = await db.insert(s.users).values({ name: "Demo", email: "demo-recorded@example.com" }).returning();
    userId = user!.id;
    for (const bank of recorded.banks) {
      const [item] = await withUser(db, userId, (tx) =>
        tx
          .insert(s.plaidItems)
          .values({ userId, plaidItemId: `recorded-${bank.institution}`, accessTokenEncrypted: encryptToken("access-sandbox-recorded", KEY), connectedAt: new Date("2026-12-08T09:00:00-05:00") })
          .returning({ id: s.plaidItems.id }),
      );
      const plaid = replay(bank.pages as unknown as SyncPage[]);
      expect(await syncItem({ db, plaid, tokenKey: KEY }, item!.id)).toMatchObject({ status: "ok" });
      // E1 on real data: again, nothing changes.
      expect(await syncItem({ db, plaid, tokenKey: KEY }, item!.id)).toMatchObject({ status: "ok", added: 0, modified: 0, removed: 0 });
    }
  });
  afterAll(() => drop?.());

  const stored = () => withUser(db, userId, (tx) => tx.select().from(s.transactions));

  test("E8 every December row arrives exactly once, money out negative (E10)", async () => {
    const key = (amount: number | null, day: string | null) => `${amount} ${day}`;
    const expected = sandboxRows(recorded.recordedOn).map((r) => key(r.amount, r.postedDate));
    const got = (await stored()).map((r) => key(r.amountCents, r.postedDate));
    expect(got.sort()).toEqual(expected.sort());
    expect(new Set((await stored()).map((r) => r.providerTransactionId)).size).toBe(got.length);
    expect(decemberRows.length - expected.length).toBe(5); // left out: the pending rows (Lilia, two bar tabs), and two January rows the sandbox can't hold yet
  });

  test("F5 the $1.75 Venmo instant transfer fee is its own row", async () => {
    const fee = (await stored()).filter((r) => r.amountCents === -175);
    expect(fee).toHaveLength(1);
    expect(fee[0]?.merchant).toBe("Instant transfer fee");
  });

  test("history before Tab: November's rows are kept as is, marked before Tab", async () => {
    const before = (await readTab(db, userId)).rows.filter((r) => r.row.beforeTab).map((r) => r.row.name);
    expect(before.sort()).toEqual(["Via Carota", "Whole Foods"]);
  });

  test("I3 accounts keep only the last four digits", async () => {
    const accounts = await withUser(db, userId, (tx) => tx.select({ name: s.accounts.name, mask: s.accounts.mask }).from(s.accounts));
    expect(accounts).toEqual(expect.arrayContaining([{ name: "Chase Checking", mask: "0193" }, { name: "Chase Sapphire", mask: "4821" }]));
    for (const a of accounts) expect(a.mask ?? "").toMatch(/^\d{0,4}$/);
  });
});
