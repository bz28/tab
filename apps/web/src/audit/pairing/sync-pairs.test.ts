import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { check, ME } from "@tab/ledger";
import { appendFileSync } from "node:fs";
import { eq } from "drizzle-orm";
const note = (label: string, v: unknown) => appendFileSync("/tmp/tabaudit-pairing/log.txt", `${label} ${JSON.stringify(v)}\n`);
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

import { invalid } from "@/lib/labels/apply";
import { readTab } from "@/lib/server/labels/read";
import { change, runPairing } from "@/lib/server/labels/write-path";
import { VENMO_INSTITUTION } from "@/lib/server/plaid/kind";
import { type SyncDeps, syncItem } from "@/lib/server/plaid/sync";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

/** Audit: pairs through the real sync (FakeBank) when a side is removed, re-versioned, or pending. Made-up data. */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 7).toString("base64");
const CHECKING = "acct-checking";
const CARD = "acct-card";
const VENMO = "acct-venmo";

describe.skipIf(!serverUrl)("audit: pairs across sync changes", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let chase: FakeBank;
  let venmo: FakeBank;
  let userId: string;
  let chaseItem: string;
  let venmoItem: string;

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
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    const login = (bank: FakeBank, institutionId: string, at: string) =>
      withUser(db, userId, (tx) =>
        tx
          .insert(s.plaidItems)
          .values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, institutionId, institutionName: institutionId, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date(at) })
          .returning({ id: s.plaidItems.id }),
      );
    chaseItem = (await login(chase, "ins_56", "2026-11-01T12:00:00-05:00"))[0]!.id;
    venmoItem = (await login(venmo, VENMO_INSTITUTION, "2026-11-01T12:00:00-05:00"))[0]!.id;
  });

  const deps = (bank: FakeBank): SyncDeps => ({ db, plaid: bank, tokenKey: KEY });
  const sync = async () => {
    await syncItem(deps(chase), chaseItem);
    await syncItem(deps(venmo), venmoItem);
  };
  const tab = () => readTab(db, userId, { from: "2026-12-01", to: "2026-12-31" });
  const idOf = async (providerId: string) => {
    const rows = await withUser(db, userId, (tx) => tx.select({ id: s.transactions.id, sup: s.transactions.supersededById }).from(s.transactions).where(eq(s.transactions.providerTransactionId, providerId)));
    return rows.find((r) => r.sup === null)!.id;
  };
  const sound = async () => {
    const t = await tab();
    expect(check(t.state.ledger)).toEqual([]);
    return { t, invalid: invalid(t.state) };
  };

  const chaseVenmo = (amount = 82, extra: Partial<Parameters<typeof plaidTxn>[0]> = {}) =>
    plaidTxn({ id: "c-82", account: CHECKING, amount, name: "Venmo", date: "2026-12-12", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });
  const venmoPay = (amount = 82, extra: Partial<Parameters<typeof plaidTxn>[0]> = {}) =>
    plaidTxn({ id: "v-82", account: VENMO, amount, name: 'Alex Chen "dinner"', date: "2026-12-11", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });

  test("baseline: a Venmo paid from Chase counts once ($82)", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    const { t } = await sound();
    expect(t.totals.totalPaid).toBe(8200);
    expect(Object.keys(t.state.pairs)).toHaveLength(1);
  });

  test("the Venmo side removed by the bank: the $82 that left Chase still counts once", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    venmo.remove("v-82");
    await syncItem(deps(venmo), venmoItem);
    const { t, invalid: bad } = await sound();
    note("removed-counted", { totalPaid: t.totals.totalPaid, pairs: t.state.pairs, invalid: bad, chaseType: t.rows.find((r) => r.row.providerTransactionId === "c-82")?.labels.type });
    expect(t.totals.totalPaid, "money left Chase once").toBe(8200);
  });

  test("after the Venmo side is removed: other changes still save, and Unpair brings the $82 back", async () => {
    chase.add(chaseVenmo(), plaidTxn({ id: "c-food", account: CHECKING, amount: 20, name: "Deli", date: "2026-12-12", category: "FOOD_AND_DRINK" }));
    venmo.add(venmoPay());
    await sync();
    venmo.remove("v-82");
    await syncItem(deps(venmo), venmoItem);
    const other = await change(db, userId, "user", { kind: "setNote", rowId: await idOf("c-food"), note: "lunch" });
    const un = await change(db, userId, "user", { kind: "unpair", hiddenRowId: await idOf("c-82") });
    const { t, invalid: bad } = await sound();
    note("removed-then-unpair", { other: other.ok, unpair: un.ok ? "ok" : un.error, totalPaid: t.totals.totalPaid, invalid: bad });
  });

  test("the Venmo side removed and re-sent, while a second Venmo for $82 arrives: the stale pair hides the tie", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    venmo.remove("v-82").add(venmoPay(82, { id: "v-82b" }), venmoPay(82, { id: "v-82c", name: 'Sam Park "tix"', date: "2026-12-12" }));
    await syncItem(deps(venmo), venmoItem);
    const { t } = await sound();
    note("reissued-two", { totalPaid: t.totals.totalPaid, ties: t.state.ties, pairs: Object.keys(t.state.pairs).length });
  });

  test("the Chase side removed and re-sent under a new id: the Venmo stays held by the dead pair, so $82 counts twice", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    chase.remove("c-82").add(chaseVenmo(82, { id: "c-82b" }));
    await syncItem(deps(chase), chaseItem);
    const { t, invalid: bad } = await sound();
    note("chase-reissued", { totalPaid: t.totals.totalPaid, yourSpend: t.totals.yourSpend, pairs: t.state.pairs, ties: t.state.ties, invalid: bad.map((b) => b.key) });
    expect(t.totals.totalPaid, "one $82 left Chase, for one Venmo").toBe(8200);
  });

  test("the Chase side removed by the bank: the Venmo counts once", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    chase.remove("c-82");
    await syncItem(deps(chase), chaseItem);
    const { t, invalid: bad } = await sound();
    note("removed-hidden", { totalPaid: t.totals.totalPaid, invalid: bad });
    expect(t.totals.totalPaid).toBe(8200);
  });

  test("the Venmo side removed and re-sent under a new id (Plaid re-issues it): counts once, pairs again", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    venmo.remove("v-82").add(venmoPay(82, { id: "v-82b" }));
    await syncItem(deps(venmo), venmoItem);
    const { t, invalid: bad } = await sound();
    note("reissued", { totalPaid: t.totals.totalPaid, pairs: t.state.pairs, invalid: bad });
    expect(t.totals.totalPaid).toBe(8200);
  });

  test("a new version of the Venmo side (its note changed): the pair moves, counts once", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    venmo.modify(venmoPay(82, { name: 'Alex Chen "dinner + tip"' }));
    await syncItem(deps(venmo), venmoItem);
    const { t, invalid: bad } = await sound();
    expect(bad).toEqual([]);
    expect(t.state.pairs[await idOf("c-82")]).toBe(await idOf("v-82"));
    expect(t.totals.totalPaid).toBe(8200);
  });

  test("a new version of the Chase side: the pair moves, counts once", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    chase.modify(chaseVenmo(82, { name: "VENMO PAYMENT 1023" }));
    await syncItem(deps(chase), chaseItem);
    const { t, invalid: bad } = await sound();
    expect(bad).toEqual([]);
    expect(t.state.pairs[await idOf("c-82")]).toBe(await idOf("v-82"));
    expect(t.totals.totalPaid).toBe(8200);
  });

  test("a new version of the Venmo side for a different amount ($82 → $85): counts $85 once", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    venmo.modify(venmoPay(85));
    chase.modify(chaseVenmo(85));
    await sync();
    const { t, invalid: bad } = await sound();
    note("amount-changed", { totalPaid: t.totals.totalPaid, pairs: t.state.pairs, invalid: bad });
    expect(t.totals.totalPaid).toBe(8500);
  });

  test("the Chase side pending, then posted: count while pending, then once", async () => {
    chase.add(chaseVenmo(82, { id: "c-82-p", pending: true }));
    venmo.add(venmoPay());
    await sync();
    const pending = (await sound()).t.totals.totalPaid;
    chase.remove("c-82-p").add(chaseVenmo(82, { pendingId: "c-82-p" }));
    await syncItem(deps(chase), chaseItem);
    const { t } = await sound();
    note("pending", { whilePending: pending, afterPosting: t.totals.totalPaid });
    expect(t.totals.totalPaid).toBe(8200);
    expect(pending, "while Chase shows it pending").toBe(8200);
  });

  test("card payment: checking side pending then posted; both sides count nowhere once posted", async () => {
    const out = (extra: Partial<Parameters<typeof plaidTxn>[0]> = {}) =>
      plaidTxn({ id: "c-pay", account: CHECKING, amount: 500, name: "CHASE CREDIT CRD AUTOPAY", date: "2026-12-09", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER", ...extra });
    chase.add(out({ id: "c-pay-p", pending: true }), plaidTxn({ id: "card-in", account: CARD, amount: -500, name: "Payment Thank You-Mobile", date: "2026-12-09", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
    await syncItem(deps(chase), chaseItem);
    const pending = (await sound()).t;
    chase.remove("c-pay-p").add(out({ pendingId: "c-pay-p" }));
    await syncItem(deps(chase), chaseItem);
    const { t } = await sound();
    note("card pending", { whilePending: pending.totals.totalPaid, left: pending.moneyLeft, after: t.totals.totalPaid, afterLeft: t.moneyLeft, pairs: t.state.pairs });
    expect(t.totals.totalPaid).toBe(0);
    expect(t.moneyLeft).toEqual([]);
  });

  test("cash out to Chase: unpairing counts the Venmo transfer as spend (by design D7)", async () => {
    chase.add(plaidTxn({ id: "c-in", account: CHECKING, amount: -243.5, name: "Venmo", date: "2026-12-21", category: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" }));
    venmo.add(plaidTxn({ id: "v-out", account: VENMO, amount: 243.5, name: "Standard transfer", date: "2026-12-20", category: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" }));
    await sync();
    const { t } = await sound();
    expect(t.totals.totalPaid).toBe(0);
    const un = await change(db, userId, "user", { kind: "unpair", hiddenRowId: Object.keys(t.state.pairs)[0]! });
    expect(un.ok).toBe(true);
    const after = (await sound()).t;
    note("unpair cashout", { totalPaid: after.totals.totalPaid, left: after.moneyLeft });
  });

  test("running pairing twice is a no-op; split on the Venmo stays", async () => {
    chase.add(chaseVenmo());
    venmo.add(venmoPay());
    await sync();
    await change(db, userId, "user", { kind: "createPerson", name: "Alex" });
    const t0 = await tab();
    const alex = t0.state.ledger.people[0]!.id;
    const r = await change(db, userId, "user", { kind: "splitEven", rowId: await idOf("v-82"), people: [ME, alex] });
    expect(r.ok).toBe(true);
    const again = await runPairing(db, userId);
    expect(again.paired).toEqual([]);
    const { t } = await sound();
    expect(t.totals.totalPaid).toBe(8200);
    expect(t.totals.yourSpend).toBe(4100);
  });
});
