import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { readTab } from "@/lib/server/labels/read";
import { change } from "@/lib/server/labels/write-path";
import { homeView } from "@/lib/server/screens/home";
import { personSheet, peopleList } from "@/lib/labels/sheets";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";
import { syncItem, type SyncDeps } from "@/lib/server/plaid/sync";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64");
const CARD = "acct-card";
const DEC = { kind: "month", from: "2026-12-01", to: "2026-12-31" } as const;

describe.skipIf(!serverUrl)("bank removes a row that a payback is linked through", () => {
  let db: Db; let drop: () => Promise<void>;
  beforeAll(async () => { const t = await createTestDatabase(serverUrl ?? ""); db = t.db; drop = t.drop; });
  afterAll(() => drop?.());

  async function setup() {
    const bank = new FakeBank().account(CARD, "Made-up Card", "1111", "credit", "credit card").account("acct-chk", "Made-up Checking", "2222");
    const deps: SyncDeps = { db, plaid: bank, tokenKey: KEY };
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    const userId = user!.id;
    const [item] = await withUser(db, userId, (tx) => tx.insert(s.plaidItems).values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-12-01T12:00:00-05:00") }).returning({ id: s.plaidItems.id }));
    const ok = async (c: unknown) => { const r = await change(db, userId, "user", c); if (!r.ok) throw new Error(r.error); };
    await ok({ kind: "createPerson", name: "Sam Park" });
    const sam = (await readTab(db, userId)).state.ledger.people.find((p) => p.name === "Sam Park")!.id;
    bank.add(
      plaidTxn({ id: "pend-dinner", account: CARD, amount: 60, name: "Made-up Bistro", date: "2026-12-10", pending: true, category: "FOOD_AND_DRINK" }),
      plaidTxn({ id: "zelle-sam", account: "acct-chk", amount: -30, name: "Zelle from Sam Park", date: "2026-12-11", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }),
    );
    await syncItem(deps, item!.id);
    const rows = (await readTab(db, userId)).state.ledger.rows;
    const dinner = rows.find((r) => r.name === "Made-up Bistro")!.id;
    const zelle = rows.find((r) => r.name === "Zelle from Sam Park")!.id;
    await ok({ kind: "splitEven", rowId: dinner, people: [ME, sam] });
    await ok({ kind: "link", paymentRowId: zelle, picks: [{ share: { rowId: dinner, person: sam } }] });
    return { bank, sync: () => syncItem(deps, item!.id), userId, sam, dinner, zelle };
  }
  const show = async (userId: string, sam: string) => {
    const tab = await readTab(db, userId);
    const card = personSheet(tab.state, sam)!.card;
    const home = homeView(tab, DEC as never, "2026-12-31");
    return { card, owedToYou: home.owedToYou, people: peopleList(tab.state).people.map((p) => [p.name, p.owesYou]), notLinked: home.moneyLeft, problems: check(tab.state.ledger).map((p) => p.code) };
  };

  test("the pending charge is dropped (it never posts): Sam reads as 'You owe Sam $30.00'", async () => {
    const x = await setup();
    console.log("before", JSON.stringify(await show(x.userId, x.sam)));
    x.bank.remove("pend-dinner");
    await x.sync();
    const after = await show(x.userId, x.sam);
    console.log("after ", JSON.stringify(after));
    expect(after.card.owesYou).toBe(0);
  });

  test("the payment is dropped (a Zelle reversed): Sam reads as settled though no money came", async () => {
    const x = await setup();
    x.bank.remove("zelle-sam");
    await x.sync();
    const after = await show(x.userId, x.sam);
    console.log("after ", JSON.stringify(after));
    expect(after.card.owesYou).toBe(3000);
  });
});
