import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { peopleList, personSheet, rowSheet } from "@/lib/labels/sheets";
import { readTab } from "@/lib/server/labels/read";
import { change } from "@/lib/server/labels/write-path";
import { homeView } from "@/lib/server/screens/home";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

import { syncItem, type SyncDeps } from "./sync";

/**
 * The bank drops a row a payback goes through (E14, E15): the payback counts nowhere, on every screen at once, and
 * it's flagged on the side still here. Through the real sync, with a fake bank; every name and amount is made up.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64");
const CARD = "acct-card";
const DEC = { kind: "month", from: "2026-12-01", to: "2026-12-31" } as const;

describe.skipIf(!serverUrl)("the bank drops a row a payback goes through", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
  });
  afterAll(() => drop?.());

  /** A pending $60.00 dinner split with Sam, and Sam's $30.00 Zelle linked to his share. */
  async function setup() {
    const bank = new FakeBank().account(CARD, "Made-up Card", "1111", "credit", "credit card").account("acct-chk", "Made-up Checking", "2222");
    const deps: SyncDeps = { db, plaid: bank, tokenKey: KEY };
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    const userId = user!.id;
    const [item] = await withUser(db, userId, (tx) =>
      tx
        .insert(s.plaidItems)
        .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-12-01T12:00:00-05:00") })
        .returning({ id: s.plaidItems.id }),
    );
    const ok = async (c: unknown) => {
      const r = await change(db, userId, "user", c);
      if (!r.ok) throw new Error(r.error);
    };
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
    return { bank, sync: () => syncItem(deps, item!.id), ok, userId, sam, dinner, zelle };
  }
  /** Every screen that shows what Sam owes, and the Zelle's "$X left". */
  const show = async (userId: string, sam: string) => {
    const tab = await readTab(db, userId);
    const home = homeView(tab, DEC, "2026-12-31");
    const people = peopleList(tab.state);
    return {
      card: personSheet(tab.state, sam)!.card.owesYou,
      home: home.owedToYou,
      homeList: home.owing.map((p) => [p.name, p.owes]),
      people: [people.total, people.people.map((p) => p.owesYou)],
      notLinked: home.moneyLeft,
      // check() names what the drop left (the sync's doing); the write path lets it be, and refuses a change adding one.
      problems: check(tab.state.ledger).map((p) => p.code),
    };
  };

  test("E14 the pending charge is dropped (it never posts): Sam owes $0.00, not 'You owe Sam $30.00'; the Zelle is $30.00 not linked yet, flagged to relink", async () => {
    const x = await setup();
    x.bank.remove("pend-dinner");
    await x.sync();
    expect(await show(x.userId, x.sam)).toEqual({ card: 0, home: 0, homeList: [], people: [0, [0]], notLinked: { cents: 3000, payments: 1 }, problems: ["settlement-on-dropped-row"] });
    const tab = await readTab(db, x.userId);
    const flag = rowSheet(tab.state, x.zelle)!.loose;
    expect(flag.map((l) => [l.words, l.relink])).toEqual([["The bank dropped Made-up Bistro: relink Sam Park's $30.00", `/activity/${x.zelle}/link`]]);
    expect(rowSheet(tab.state, x.zelle)!.linkedTo).toEqual([]);
    expect(personSheet(tab.state, x.sam)!.dropped.map((l) => l.words)).toEqual(["The bank dropped Made-up Bistro: relink Sam Park's $30.00"]);
    // Sam's page lists no payback that no longer counts.
    expect(personSheet(tab.state, x.sam)!.items.filter((i) => i.kind === "link")).toEqual([]);

    // "It's handled" takes the link off: no number moves, and the flag is gone.
    await x.ok(flag[0]!.handled);
    expect(await show(x.userId, x.sam)).toEqual({ card: 0, home: 0, homeList: [], people: [0, [0]], notLinked: { cents: 3000, payments: 1 }, problems: [] });
    expect(personSheet((await readTab(db, x.userId)).state, x.sam)!.dropped).toEqual([]);
  });

  test("E14 the payment is dropped (a Zelle reversed): Sam owes $30.00 again, flagged on the dinner to link other money", async () => {
    const x = await setup();
    x.bank.remove("zelle-sam");
    await x.sync();
    expect(await show(x.userId, x.sam)).toEqual({ card: 3000, home: 3000, homeList: [["Sam Park", 3000]], people: [3000, [3000]], notLinked: { cents: 0, payments: 0 }, problems: ["link-from-gone-payment"] });
    const tab = await readTab(db, x.userId);
    expect(rowSheet(tab.state, x.dinner)!.loose.map((l) => [l.words, l.relink])).toEqual([
      ["The bank dropped Zelle from Sam Park, so Sam Park's $30.00 on Made-up Bistro isn't paid back now", `/activity/${x.dinner}/share/${x.sam}`],
    ]);
    expect(rowSheet(tab.state, x.dinner)!.shares.find((sh) => sh.person === x.sam)).toMatchObject({ open: 3000, settled: [] });
  });

  test("E14 the pending charge posts under a new id: the link moves there and counts again, with no flag", async () => {
    const x = await setup();
    x.bank.remove("pend-dinner").add(plaidTxn({ id: "post-dinner", account: CARD, amount: 60, name: "Made-up Bistro", date: "2026-12-11", pendingId: "pend-dinner", category: "FOOD_AND_DRINK" }));
    await x.sync();
    expect(await show(x.userId, x.sam)).toEqual({ card: 0, home: 0, homeList: [], people: [0, [0]], notLinked: { cents: 0, payments: 0 }, problems: [] });
    expect(personSheet((await readTab(db, x.userId)).state, x.sam)!.dropped).toEqual([]);
  });
});
