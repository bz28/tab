import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { peopleList, personSheet, rowLinks, rowSheet } from "@/lib/labels/sheets";
import { readTab } from "@/lib/server/labels/read";
import { change, history, undo } from "@/lib/server/labels/write-path";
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
    // Sam's page lists no payback that no longer counts, and neither does the Zelle's own screen (its Links say the same as its "$X left").
    expect(personSheet(tab.state, x.sam)!.items.filter((i) => i.kind === "link")).toEqual([]);
    const links = rowLinks(tab.state, x.zelle);
    expect([links.fromThis, links.toThis, links.dropped.map((l) => l.words)]).toEqual([[], [], ["The bank dropped Made-up Bistro: relink Sam Park's $30.00"]]);
    expect(flag[0]?.dropped).toBe(true);

    // "It's handled" takes the link off: no number moves, and the flag is gone.
    await x.ok(flag[0]!.handled);
    expect(await show(x.userId, x.sam)).toEqual({ card: 0, home: 0, homeList: [], people: [0, [0]], notLinked: { cents: 3000, payments: 1 }, problems: [] });
    expect(personSheet((await readTab(db, x.userId)).state, x.sam)!.dropped).toEqual([]);
    // It can't be put back (a link through a dropped row is refused), so the screen offers no Undo; if asked, it says why.
    const [handled] = (await history(db, x.userId, x.zelle)).slice(-1);
    // Its history says it in the flag's own words (`droppedWords`, the one wording).
    expect(handled?.before).toBe(flag[0]!.words);
    expect(await undo(db, x.userId, "user", handled!.id)).toEqual({ ok: false, error: "The bank dropped that purchase, so nothing can be paid back on it now" });
  });

  test("E14 a payment another way on a dropped charge: It's handled takes exactly that piece off; the payment's other pieces stay as they were", async () => {
    const x = await setup();
    const tacos = await withUser(db, x.userId, async (tx) => {
      const [r] = await tx.insert(s.transactions).values({ userId: x.userId, accountId: (await tx.select().from(s.accounts))[0]!.id, provider: "fixture", providerTransactionId: `t-${crypto.randomUUID()}`, amountCents: -4000, currency: "USD", postedDate: "2026-12-12", pending: false, merchant: "Made-up Tacos", bankCategory: "FOOD_AND_DRINK", raw: { fixture: true } }).returning({ id: s.transactions.id });
      return r!.id;
    });
    await x.ok({ kind: "unlink", paymentRowId: x.zelle, share: { rowId: x.dinner, person: x.sam } });
    await x.ok({ kind: "splitEven", rowId: tacos, people: [ME, x.sam] });
    // Sam paid $50.00 in cash: $30.00 of the dinner, $20.00 of the tacos.
    await x.ok({ kind: "paidAnotherWay", person: x.sam, amount: 5000, date: "2026-12-13", how: "Cash", shares: [{ rowId: x.dinner, person: x.sam }, { rowId: tacos, person: x.sam }] });
    x.bank.remove("pend-dinner");
    await x.sync();
    let tab = await readTab(db, x.userId);
    const [flag] = personSheet(tab.state, x.sam)!.dropped;
    expect(flag?.words).toBe("The bank dropped Made-up Bistro, so Sam Park's $30.00 paid in cash isn't on anything now");
    expect(flag?.handled).toMatchObject({ kind: "takeOffDropped", settlement: "cash", share: { rowId: x.dinner, person: x.sam } });
    const others = tab.state.ledger.settlements.filter((x2) => !("rowId" in x2.share && x2.share.rowId === x.dinner));
    await x.ok(flag!.handled);
    tab = await readTab(db, x.userId);
    // Exactly that piece came off: every other settlement is as it was, the tacos' piece at its own $20.00.
    expect(tab.state.ledger.settlements.filter((x2) => !("rowId" in x2.share && x2.share.rowId === x.dinner))).toEqual(others);
    expect(personSheet(tab.state, x.sam)!.dropped).toEqual([]);
    expect(personSheet(tab.state, x.sam)!.items.filter((i) => i.kind === "cashPayment").map((i) => i.amount)).toEqual([2000]);
    expect(check(tab.state.ledger)).toEqual([]);
  });

  test("E14 a payment another way whose only piece is on a dropped charge: It's handled takes it off, and the empty payment goes with it", async () => {
    const x = await setup();
    await x.ok({ kind: "unlink", paymentRowId: x.zelle, share: { rowId: x.dinner, person: x.sam } });
    await x.ok({ kind: "paidAnotherWay", person: x.sam, amount: 3000, date: "2026-12-13", how: "Cash" });
    x.bank.remove("pend-dinner");
    await x.sync();
    const [flag] = personSheet((await readTab(db, x.userId)).state, x.sam)!.dropped;
    expect(flag?.handled?.kind).toBe("takeOffDropped");
    await x.ok(flag!.handled);
    const tab = await readTab(db, x.userId);
    expect([personSheet(tab.state, x.sam)!.dropped, tab.state.cashPayments, check(tab.state.ledger)]).toEqual([[], [], []]);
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
    // The dinner's own screen lists no payback from it, as its share reads open.
    expect(rowLinks(tab.state, x.dinner).toThis).toEqual([]);
  });

  test("E14 the pending charge posts under a new id: the link moves there and counts again, with no flag", async () => {
    const x = await setup();
    x.bank.remove("pend-dinner").add(plaidTxn({ id: "post-dinner", account: CARD, amount: 60, name: "Made-up Bistro", date: "2026-12-11", pendingId: "pend-dinner", category: "FOOD_AND_DRINK" }));
    await x.sync();
    expect(await show(x.userId, x.sam)).toEqual({ card: 0, home: 0, homeList: [], people: [0, [0]], notLinked: { cents: 0, payments: 0 }, problems: [] });
    expect(personSheet((await readTab(db, x.userId)).state, x.sam)!.dropped).toEqual([]);
  });

  test("E14 It's handled never takes off a payback that still counts", async () => {
    const x = await setup();
    const r = await change(db, x.userId, "user", { kind: "takeOffDropped", settlement: "link", share: { rowId: x.dinner, person: x.sam }, paymentRowId: x.zelle });
    expect(r).toEqual({ ok: false, error: "That still counts: unlink it instead" });
  });
});
