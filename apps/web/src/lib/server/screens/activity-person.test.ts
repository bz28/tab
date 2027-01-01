import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { personSheet } from "@/lib/labels/sheets";
import { december } from "@/lib/server/labels/test-helpers";
import { noFilters } from "@/lib/tab/views";

import { filterRows } from "./activity";

/** T8: Activity's person filter lists every payment linked to them, one linked only to their starting balance too. */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("Activity's person filter", () => {
  let t: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeAll(async () => (t = await createTestDatabase(serverUrl ?? "")));
  afterAll(async () => t?.drop());

  test("T8 Alex's $40.00 Venmo linked only to his starting balance: Alex's filter lists it, as his page does", async () => {
    const d = await december(t.db);
    const alex = d.person("alex");
    const balance = (await d.state()).ledger.startingBalances.find((b) => b.person === alex)!;
    await d.ok({ kind: "link", paymentRowId: d.row("venmo-alex-40"), picks: [{ share: { startingBalanceId: balance.id } }] });
    const tab = await d.view();
    const listed = filterRows(tab, { ...noFilters, person: alex }).map((v) => v.row.id);
    expect(listed).toContain(d.row("venmo-alex-40"));
    const onPage = personSheet(tab.state, alex)!.items.flatMap((i) => (i.kind === "link" ? [i.payment.id] : []));
    expect(onPage).toContain(d.row("venmo-alex-40"));
  });
});
