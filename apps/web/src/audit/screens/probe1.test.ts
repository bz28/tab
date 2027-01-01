import { createTestDatabase, testDatabaseUrl, } from "@tab/db/testing";
import { schema as s, withUser } from "@tab/db";
import { ME } from "@tab/ledger";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { homeView } from "@/lib/server/screens/home";
import { peopleList, personSheet } from "@/lib/labels/sheets";
import { december } from "@/lib/server/labels/test-helpers";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const DEC = { kind: "month", from: "2026-12-01", to: "2026-12-31" } as const;

describe.skipIf(!serverUrl)("probe", () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => { t = await createTestDatabase(serverUrl ?? ""); });
  afterAll(async () => { await t?.drop(); });

  test("H1 standalone refund split with a friend: Home owed-to-you vs its list", async () => {
    const d = await december(t.db);
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    const refund = await d.arrive({ amount: 2000, name: "Uniqlo refund", bankCategory: "GENERAL_MERCHANDISE", date: "2026-12-20" });
    await d.ok({ kind: "setType", rowId: refund, type: "Refund" }).catch((e) => console.log("setType refund", String(e)));
    console.log("refund labels", JSON.stringify((await d.state()).ledger.labels[refund]));
    const r = await d.change({ kind: "splitEven", rowId: refund, people: [ME, d.person("sam")] });
    console.log("split refund", JSON.stringify(r).slice(0, 200));
    const tab = await d.view();
    const home = homeView(tab, DEC, "2026-12-31");
    const list = home.owing.reduce((a, p) => a + p.owes, 0);
    console.log("home owedToYou", home.owedToYou, "owing list", JSON.stringify(home.owing.map((p) => [p.name, p.owes])), "sum", list);
    const pl = peopleList(tab.state);
    console.log("people", pl.total, JSON.stringify(pl.people.map((p) => [p.name, p.owesYou])));
    const sam = personSheet(tab.state, d.person("sam"))!;
    console.log("sam card", JSON.stringify(sam.card), "open", JSON.stringify(sam.open.map((o) => o.open)));
    expect(home.owedToYou).toBe(list);
  });

  test("H2 bank removes a purchase after its share was paid back", async () => {
    const d = await december(t.db);
    const tabA = d.row("bar-tab-a");
    await withUser(t.db, d.userId, (tx) => tx.update(s.transactions).set({ removed: false }).where(inArray(s.transactions.id, [tabA])));
    await d.ok({ kind: "splitEven", rowId: tabA, people: [ME, d.person("sam")] });
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-sam-jan2"), picks: [{ share: d.share("bar-tab-a", "sam") }] });
    const before = personSheet((await d.view()).state, d.person("sam"))!.card;
    await withUser(t.db, d.userId, (tx) => tx.update(s.transactions).set({ removed: true }).where(inArray(s.transactions.id, [tabA])));
    const tab = await d.view();
    const after = personSheet(tab.state, d.person("sam"))!;
    console.log("sam before", JSON.stringify(before), "after", JSON.stringify(after.card), "items", JSON.stringify(after.items.map((i) => [i.kind, i.amount])));
    const home = homeView(tab, DEC, "2026-12-31");
    console.log("home owed", home.owedToYou, "moneyLeft", JSON.stringify(home.moneyLeft));
    const left = tab.rows.find((r) => r.row.id === d.row("venmo-sam-jan2"))!.left;
    console.log("sam payment left", left, "loose", JSON.stringify(tab.state.loose));
    expect(after.card.owesYou).toBeGreaterThanOrEqual(0);
  });
});
