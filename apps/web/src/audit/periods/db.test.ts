import { type Db, encryptToken, schema as s, withUser } from "@tab/db";
import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { COUNTED, ME, NEW_YORK, totals } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { readTab } from "@/lib/server/labels/read";
import { change } from "@/lib/server/labels/write-path";
import { activityPage } from "@/lib/server/screens/activity";
import { homeView } from "@/lib/server/screens/home";
import { type SyncDeps, syncItem } from "@/lib/server/plaid/sync";
import { periodFilters } from "@/lib/tab/home";
import { datePresets, periodAround, type Period } from "@/lib/tab/period";
import { filtersToQuery } from "@/lib/tab/views";
import { FakeBank, plaidTxn } from "@/test/fake-plaid";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const KEY = Buffer.alloc(32, 9).toString("base64");
const CARD = "acct-card";

describe.skipIf(!serverUrl)("audit: dates through the real sync and screens", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let userId: string;
  beforeAll(async () => {
    const t = await createTestDatabase(serverUrl ?? "");
    db = t.db;
    drop = t.drop;
    const bank = new FakeBank().account(CARD, "Chase Sapphire", "4821", "credit", "credit card");
    const deps: SyncDeps = { db, plaid: bank, tokenKey: KEY };
    const [user] = await db.insert(s.users).values({ name: "Demo", email: `demo-${crypto.randomUUID()}@example.com` }).returning();
    userId = user!.id;
    const [item] = await withUser(db, userId, (tx) =>
      tx.insert(s.plaidItems).values({ userId, plaidItemId: `fake-${crypto.randomUUID()}`, accessTokenEncrypted: encryptToken(bank.accessToken, KEY), connectedAt: new Date("2026-03-01T12:00:00-05:00") }).returning({ id: s.plaidItems.id }),
    );
    const at = (t: ReturnType<typeof plaidTxn>, dt: string) => ({ ...t, authorized_datetime: dt }) as ReturnType<typeof plaidTxn>;
    bank.add(
      // 11:30pm Dec 31 in New York, posts Jan 2; the bank's authorized_date says Jan 1 (UTC).
      at(plaidTxn({ id: "t-nye", account: CARD, amount: 40, name: "Bar", date: "2027-01-02", authorizedDate: "2027-01-01", category: "FOOD_AND_DRINK" }), "2027-01-01T04:30:00Z"),
      // 1:30am EST on the spring-forward night (Mar 8 2026), posts Mar 9.
      at(plaidTxn({ id: "t-dst", account: CARD, amount: 12.34, name: "Diner", date: "2026-03-09", authorizedDate: "2026-03-08", category: "FOOD_AND_DRINK" }), "2026-03-08T06:30:00Z"),
      // 11:59pm Saturday Dec 26 NY: last second of a week.
      at(plaidTxn({ id: "t-sat", account: CARD, amount: 10, name: "Late", date: "2026-12-28", authorizedDate: "2026-12-27", category: "FOOD_AND_DRINK" }), "2026-12-27T04:59:59Z"),
      // 12:00am Sunday Dec 27 NY: first second of the next week.
      at(plaidTxn({ id: "t-sun", account: CARD, amount: 20, name: "Early", date: "2026-12-28", authorizedDate: "2026-12-27", category: "FOOD_AND_DRINK" }), "2026-12-27T05:00:00Z"),
      plaidTxn({ id: "t-jan", account: CARD, amount: 5, name: "Coffee", date: "2027-01-02", category: "FOOD_AND_DRINK" }),
      plaidTxn({ id: "t-dec", account: CARD, amount: 7.77, name: "Lunch", date: "2026-12-30", category: "FOOD_AND_DRINK" }),
    );
    await syncItem(deps, item!.id);
    await change(db, userId, "user", { kind: "createPerson", name: "Alex" });
  });
  afterAll(() => drop?.());

  const idOf = async (name: string) => (await readTab(db, userId)).rows.find((r) => r.row.name === name)!.row.id;

  test("each row lands in the right day, week, month and year on Home and Activity", async () => {
    const tab = await readTab(db, userId);
    const alex = tab.state.ledger.people[0]!.id;
    await change(db, userId, "user", { kind: "splitEven", rowId: await idOf("Bar"), people: [ME, alex] });
    const t2 = await readTab(db, userId);
    const spend = (p: Period) => homeView(t2, p, "2027-01-02").totals.yourSpend;
    expect(spend(periodAround("month", "2026-12-15"))).toBe(2000 + 1000 + 2000 + 777);
    expect(spend(periodAround("month", "2027-01-15"))).toBe(500);
    expect(spend(periodAround("week", "2026-12-26"))).toBe(1000);
    expect(spend(periodAround("week", "2026-12-27"))).toBe(2000 + 777 + 2000 + 500);
    expect(spend(periodAround("month", "2026-03-15"))).toBe(1234);
    expect(spend(periodAround("year", "2026-06-01"))).toBe(1234 + 2000 + 1000 + 2000 + 777);
    // This week's Activity list (Dec 27 – Jan 2) spans two months: headers add up to the list and to Home.
    for (const preset of datePresets("2027-01-02")) {
      const p = preset.period;
      for (const counted of COUNTED) {
        const page = activityPage(t2, filtersToQuery(periodFilters(p, { counts: counted })), 150);
        const home = homeView(t2, p, "2027-01-02");
        const homeN = counted === "pending" ? home.totals.pending.yourSpend : home.totals[counted];
        expect(page.listed[counted], `${preset.label} ${counted}`).toBe(homeN);
        expect(page.months.reduce((a, m) => a + m.counted[counted], 0), `${preset.label} ${counted} months`).toBe(homeN);
        const ledger = totals(t2.state.ledger, { from: p.from, to: p.to, tz: NEW_YORK });
        expect(homeN).toBe(counted === "pending" ? ledger.pending.yourSpend : ledger[counted]);
      }
    }
    const week = activityPage(t2, filtersToQuery(periodFilters(periodAround("week", "2027-01-02"))), 150);
    expect(week.months.map((m) => [m.month, m.count])).toEqual([["2027-01", 1], ["2026-12", 3]]);
  });
});
