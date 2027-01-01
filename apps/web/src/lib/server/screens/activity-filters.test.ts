import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { accountWords } from "@/lib/labels/state";
import { december, type December } from "@/lib/server/labels/test-helpers";
import { activityPage, filterRows } from "@/lib/server/screens/activity";
import { filtersToQuery, isSplit, noFilters, type Filters } from "@/lib/tab/views";

/**
 * Activity's status, amount and order (T14–T16) and its short account names (T10), worked out on the server over the
 * made-up December in a real Postgres.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

describe.skipIf(!serverUrl)("Activity's filters and order", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    d = await december(testDb.db);
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "notMine", rowId: d.row("whole-foods"), people: [d.person("sam")] });
  });
  afterAll(async () => {
    await testDb?.drop();
  });
  const ids = async (filters: Partial<Filters>) => filterRows(await d.view(), { ...noFilters, ...filters }).map((v) => v.row.id);

  test("T15 To review lists exactly the rows waiting in To review", async () => {
    const tab = await d.view();
    expect(new Set(await ids({ view: "review" }))).toEqual(new Set(tab.rows.filter((r) => r.toReview && !r.row.removed).map((r) => r.row.id)));
    expect((await ids({ view: "review" })).length).toBeGreaterThan(0);
  });

  test("T15 Split lists the rows someone else has a share of: an even split and one all for Sam, not one that's only yours", async () => {
    const split = await ids({ view: "split" });
    expect(split).toContain(d.row("dinner-tacos"));
    expect(split).toContain(d.row("whole-foods"));
    expect(split).not.toContain(d.row("nye-bar"));
    const tab = await d.view();
    for (const id of split) expect(isSplit(tab.rows.find((r) => r.row.id === id)?.labels ?? ({ type: "Transfer", shares: [] } as never))).toBe(true);
  });

  test("T14 an exact amount finds it either way the money went; at least finds it and more", async () => {
    // Whole Foods −$86.40, in November and December.
    expect(new Set(await ids({ amount: { is: "exactly", cents: 8640 } }))).toEqual(new Set([d.row("whole-foods"), d.row("nov-whole-foods")]));
    // The card payment's two sides, out and in, are the only ones of $1,500.00 or more.
    expect(new Set(await ids({ amount: { is: "atLeast", cents: 150000 } }))).toEqual(new Set([d.row("card-payment-out"), d.row("card-payment-in")]));
    // Other filters still narrow it: the side on the card.
    expect(await ids({ amount: { is: "atLeast", cents: 150000 }, account: (await d.state()).accounts.find((a) => a.mask === "4821")?.id ?? "" })).toEqual([d.row("card-payment-in")]);
  });

  test("T16 biggest first is one order across pages: every row once, none skipped, and no months to jump to", async () => {
    const tab = await d.view();
    const query = filtersToQuery({ ...noFilters, sort: "amount" });
    const all = filterRows(tab, { ...noFilters, sort: "amount" });
    const sizes = all.map((v) => Math.abs(v.row.amount));
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    // Page through it a few rows at a time, as scrolling does.
    const paged: string[] = [];
    let page = activityPage(tab, query, 7);
    paged.push(...page.ids);
    while (page.after && paged.length < page.count) {
      page = activityPage(tab, query, 7, page.after);
      paged.push(...page.ids);
    }
    expect(paged).toEqual(all.map((v) => v.row.id));
    expect(page.months).toEqual([]);
    // By date, the same rows, newest first, in months.
    const byDate = activityPage(tab, "", 5);
    expect(byDate.count).toBe(all.length);
    expect(byDate.months.length).toBeGreaterThan(0);
  });

  test("T10 an account in a list is its bank and last four, read from its login", async () => {
    const { state } = await d.view();
    const sapphire = state.accounts.find((a) => a.mask === "4821");
    expect(sapphire?.bank).toBe("Chase");
    expect(accountWords(sapphire, {}, "short")).toBe("Chase ··4821");
    expect(accountWords(state.accounts.find((a) => a.kind === "venmo"), {}, "short")).toBe("Venmo");
    // Search finds what the list says.
    expect(await ids({ q: "chase ··4821" })).toContain(d.row("tickets"));
  });
});
