/** AUDIT REPRO: money moved between two of your own checking accounts at two banks, both connected. */
import { encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { NEW_YORK, totals } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";

import { readTab } from "@/lib/server/labels/read";
import { runPairing } from "@/lib/server/labels/write-path";
import { syncItem } from "@/lib/server/plaid/sync";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64");
describe.skipIf(!serverUrl)("audit repro", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterAll(async () => testDb?.drop());

  test("R2 a $1,000.00 move from Chase Checking to Citi Checking counts once (in nothing)", async () => {
    const db = testDb.db;
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `r2-${crypto.randomUUID()}@example.com` }).returning();
    const userId = user!.id;
    const chase = new FakeBank().account("c-chk", "Chase Checking", "0193");
    chase.accessToken = "access-sandbox-fake-a";
    const citi = new FakeBank().account("i-chk", "Citi Checking", "3344");
    citi.accessToken = "access-sandbox-fake-b";
    chase.add(plaidTxn({ id: "out", account: "c-chk", amount: 1000, name: "Online transfer to Citi", date: "2026-12-10", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
    citi.add(plaidTxn({ id: "in", account: "i-chk", amount: -1000, name: "Online transfer from Chase", date: "2026-12-10", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
    for (const [bank, inst] of [[chase, "ins_56"], [citi, "ins_5"]] as const) {
      const [item] = await withUser(db, userId, (tx) =>
        tx.insert(s.plaidItems).values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionId: inst, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-12-01T12:00:00-05:00") }).returning({ id: s.plaidItems.id }),
      );
      expect((await syncItem({ db, plaid: bank, tokenKey: KEY }, item!.id)).status).toBe("ok");
    }
    await runPairing(db, userId);
    const tab = await readTab(db, userId);
    const t = totals(tab.state.ledger, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK });
    const view = tab.rows.map((r) => `${r.row.name}: ${r.labels.type}${r.toReview ? " (To review)" : ""}${r.left ? ` $${r.left / 100} left` : ""}`);
    console.log("R2", JSON.stringify({ pairs: tab.state.pairs, yourSpend: t.yourSpend, totalPaid: t.totalPaid, moneyLeft: tab.moneyLeft, rows: view }));
    expect(t.yourSpend).toBe(0);
    expect(t.totalPaid).toBe(0);
  });
});
