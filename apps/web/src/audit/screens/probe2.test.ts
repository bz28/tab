import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { filterRows } from "@/lib/server/screens/activity";
import { noFilters } from "@/lib/tab/home";
import { personSheet } from "@/lib/labels/sheets";
import { december } from "@/lib/server/labels/test-helpers";

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
describe.skipIf(!serverUrl)("probe2", () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => { t = await createTestDatabase(serverUrl ?? ""); });
  afterAll(async () => { await t?.drop(); });
  test("H3 Activity's person filter and a payback linked to a starting balance", async () => {
    const d = await december(t.db);
    const st = await d.state();
    const alex = d.person("alex");
    const balance = st.ledger.startingBalances.find((b) => b.person === alex)!;
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: { startingBalanceId: balance.id } }] });
    const tab = await d.view();
    const listed = filterRows(tab, { ...noFilters, person: alex }).map((v) => v.row.name + " " + v.row.amount);
    const onPage = personSheet(tab.state, alex)!.items.filter((i) => i.kind === "link").map((i) => i.kind === "link" ? i.payment.name + " " + i.payment.amount : "");
    console.log("activity person=Alex:", listed, "\nperson page links:", onPage);
    expect(filterRows(tab, { ...noFilters, person: alex }).some((v) => v.row.id === d.row("venmo-alex-40"))).toBe(true);
  });
});
