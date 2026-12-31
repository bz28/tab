import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { COUNTED, countedIn, ME, NEW_YORK, rowTotals, totals, UNCATEGORIZED, type Counted } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { peopleList } from "@/lib/labels/sheets";
import { homeView } from "@/lib/server/screens/home";
import { filterRows } from "@/lib/server/screens/activity";
import { countedHeading, periodFilters } from "@/lib/tab/home";
import type { Period } from "@/lib/tab/period";
import { filtersFrom, filtersToQuery, rowDate, type Filters } from "@/lib/tab/views";

import { december, type December } from "./test-helpers";

/**
 * Home's numbers open exactly what they add up: each one's Activity list holds exactly the rows the ledger
 * counts in it (`rowTotals`, the one definition the totals add up), and the list adds up to the number.
 * And a friend's Venmo username, set through the one write path, with history and Undo.
 */
const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
const DECEMBER: Period = { kind: "month", from: "2026-12-01", to: "2026-12-31" };
const TODAY = "2026-12-31";

describe.skipIf(!serverUrl)("P. Home's numbers and Remind", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
  });
  afterAll(async () => {
    await testDb?.drop();
  });

  /** What a filtered list adds up to, as Activity works it out: the ledger's totals over exactly its rows. */
  const listed = (tab: Awaited<ReturnType<December["view"]>>, filters: Filters) => {
    const rows = filterRows(tab, filters);
    return { rows, totals: totals(tab.state.ledger, { tz: NEW_YORK, rows: new Set(rows.map((v) => v.row.id)) }) };
  };
  /** Every row in the period that the number counts (adds something to it), by the ledger's own per-row definition. */
  const counting = (tab: Awaited<ReturnType<December["view"]>>, period: Period, counted: Counted) =>
    tab.state.ledger.rows
      .filter((r) => !r.removed && rowDate(r) >= period.from && rowDate(r) <= period.to)
      .filter((r) => {
        const t = rowTotals(tab.state.ledger, r);
        return counted === "pending" ? t.pending && t.yourSpend !== 0 : t[counted] !== 0;
      })
      .map((r) => r.id)
      .sort();

  /** The made-up December with some of its labels: tickets split three ways, tacos with Alex, Carbone with Sam and its refund. */
  const labeled = async () => {
    d = await december(testDb.db);
    await d.ok({ kind: "splitCustom", rowId: d.row("tickets"), shares: [{ person: ME, amount: -6000 }, { person: d.person("alex"), amount: -7000 }, { person: d.person("sam"), amount: -7000 }] });
    await d.ok({ kind: "splitEven", rowId: d.row("dinner-tacos"), people: [ME, d.person("alex")] });
    await d.ok({ kind: "splitEven", rowId: d.row("carbone"), people: [ME, d.person("sam")] });
    await d.ok({ kind: "refund", rowId: d.row("carbone-refund"), of: d.row("carbone") });
    return d;
  };

  test("P32 your spend, total paid, paid for others and pending each open exactly the rows they add up, before and after edits", async () => {
    await labeled();
    const check = async () => {
      const tab = await d.view();
      const home = homeView(tab, DECEMBER, TODAY);
      for (const counted of COUNTED) {
        const filters = periodFilters(DECEMBER, { counts: counted });
        // The address Home links to reads back as the same filters.
        expect(filtersFrom(new URLSearchParams(filtersToQuery(filters)))).toEqual(filters);
        const { rows, totals: t } = listed(tab, filters);
        expect(rows.map((v) => v.row.id).sort(), counted).toEqual(counting(tab, DECEMBER, counted));
        expect(countedIn(t, counted), counted).toBe(countedIn(home.totals, counted));
      }
      return home;
    };
    const before = await check();
    expect(before.totals.pending.yourSpend, "the made-up December has a pending charge").toBeGreaterThan(0);
    // On me moves Sam's tickets share into your spend; a split moves Whole Foods out of it. Both lists follow.
    await d.ok({ kind: "onMe", share: d.share("tickets", "sam") });
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("sam")] });
    const after = await check();
    expect(after.totals.yourSpend).not.toBe(before.totals.yourSpend);
  });

  test("P33 every category line, No category and Other open exactly the rows they add up, a row as the bank labeled it included", async () => {
    await labeled();
    // Before your start date, no category the bank's words map to: it counts in No category on Home, so its list shows it.
    const corner = await d.arrive({ amount: -2500, name: "Corner Store", bankCategory: null, date: "2026-11-20" });
    const period: Period = { kind: "custom", from: "2026-11-01", to: "2026-12-31" };
    const tab = await d.view();
    expect(tab.rows.find((r) => r.row.id === corner)?.row.beforeTab).toBe(true);
    const home = homeView(tab, period, TODAY);
    const lines = [
      ...home.groups.map((g) => ({ name: g.category?.name ?? "No category", cents: g.yourSpend, filters: periodFilters(period, { counts: "yourSpend", ...(g.category ? { category: g.categoryId } : { groups: [g.categoryId] }) }) })),
      { name: "Other", cents: home.other, filters: periodFilters(period, { counts: "yourSpend", groups: home.otherGroups }) },
    ];
    expect(home.otherGroups.length, "the made-up December has an Other").toBeGreaterThan(0);
    let all: string[] = [];
    for (const line of lines) {
      const { rows, totals: t } = listed(tab, line.filters);
      expect(t.yourSpend, line.name).toBe(line.cents);
      // Every listed row adds to your spend; none is left out of its line or in two.
      for (const v of rows) expect(rowTotals(tab.state.ledger, v.row).yourSpend, `${line.name}: ${v.row.name}`).not.toBe(0);
      all = [...all, ...rows.map((v) => v.row.id)];
    }
    expect(all.sort(), "the lines together are exactly the rows in your spend").toEqual(counting(tab, period, "yourSpend"));
    expect(all).toContain(corner);
    expect(home.otherGroups.includes(UNCATEGORIZED) || home.groups.some((g) => g.categoryId === UNCATEGORIZED)).toBe(true);
  });

  test("P34 the line over Activity says which number it is, for which period, and what it means; none once something else narrows it", async () => {
    d = await december(testDb.db);
    const tab = await d.view();
    const home = homeView(tab, DECEMBER, TODAY);
    const heading = (more: Partial<Filters>) => countedHeading(tab, periodFilters(DECEMBER, more));
    expect(heading({ counts: "yourSpend" })).toEqual({ title: "Your spend in December 2026", meaning: "your share of these payments", counted: "yourSpend" });
    expect(heading({ counts: "paidForOthers" })?.title).toBe("Paid for others in December 2026");
    expect(heading({ counts: "totalPaid" })?.title).toBe("Total paid in December 2026");
    expect(heading({ counts: "pending" })?.title).toBe("Pending in December 2026");
    expect(heading({ counts: "yourSpend", category: d.category("restaurants") })?.title).toBe("Restaurants in December 2026");
    expect(heading({ counts: "yourSpend", groups: [UNCATEGORIZED] })?.title).toBe("No category in December 2026");
    const other = heading({ counts: "yourSpend", groups: home.otherGroups });
    expect(other?.title).toBe("Other in December 2026");
    expect(other?.meaning).toMatch(/^your spend in /);
    expect(countedHeading(tab, periodFilters({ kind: "custom", from: "2026-12-10", to: "2026-12-12" }, { counts: "yourSpend" }))?.title).toBe(
      "Your spend in Dec 10 – Dec 12, 2026",
    );
    expect(heading({ counts: "yourSpend", q: "tacos" })).toBeNull();
    expect(heading({ counts: "totalPaid", groups: [UNCATEGORIZED] })).toBeNull();
    expect(heading({})).toBeNull();
  });

  test("P35 a Venmo username is set through the write path: @ dropped, checked, in history, undone; cleared with nothing", async () => {
    d = await december(testDb.db);
    const jordan = d.person("jordan");
    // Jordan owes you for half of Whole Foods, and has no username saved.
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, jordan] });
    expect((await d.view()).venmoHandles[jordan]).toBeUndefined();
    const entry = await d.ok({ kind: "setVenmoHandle", id: jordan, handle: "  @jordan_lee-1 " });
    expect(entry).toMatchObject({ what: "Venmo username", before: "none", after: "@jordan_lee-1", entityId: jordan, who: "user" });
    let view = await d.view();
    expect(view.venmoHandles[jordan]).toBe("jordan_lee-1");
    expect(view.state.ledger.people.find((p) => p.id === jordan)?.venmoHandle).toBe("jordan_lee-1");
    // Home's Remind now has a username for Jordan.
    expect(homeView(view, DECEMBER, TODAY).owing.find((p) => p.person === jordan)?.venmoHandle).toBe("jordan_lee-1");
    // Not a Venmo username: refused, nothing saved.
    for (const bad of ["jl", "jordan lee", "jordan!lee", "a".repeat(31)]) {
      expect(await d.refused({ kind: "setVenmoHandle", id: jordan, handle: bad }), bad).toBe("A Venmo username is 5 to 30 letters, numbers, - or _");
    }
    expect(await d.refused({ kind: "setVenmoHandle", id: jordan, handle: "jordan_lee-1" })).toBe("That's their Venmo username already");
    expect(await d.refused({ kind: "setVenmoHandle", id: "me", handle: "my-own-name" })).toBe("That person isn't here");
    // Undo takes it back; renaming keeps it.
    await d.undo(entry.id);
    expect((await d.view()).venmoHandles[jordan]).toBeUndefined();
    await d.ok({ kind: "setVenmoHandle", id: jordan, handle: "jordan_lee-1" });
    await d.ok({ kind: "renamePerson", id: jordan, name: "Jordan L." });
    view = await d.view();
    expect(view.venmoHandles[jordan]).toBe("jordan_lee-1");
    // Empty clears it.
    const cleared = await d.ok({ kind: "setVenmoHandle", id: jordan, handle: "" });
    expect(cleared).toMatchObject({ before: "@jordan_lee-1", after: "none" });
    expect((await d.view()).venmoHandles[jordan]).toBeUndefined();
  });

  test("P35 someone else's friend isn't here: another user can't set their Venmo username", async () => {
    d = await december(testDb.db);
    const other = await december(testDb.db);
    expect(await other.refused({ kind: "setVenmoHandle", id: d.person("alex"), handle: "taken-over" })).toBe("That person isn't here");
    expect((await d.view()).venmoHandles[d.person("alex")]).toBe("alex-chen-example");
  });

  test("P36 Home lists everyone who owes you with their username or none, so each gets Remind or Add Venmo username; People in the same order", async () => {
    await labeled();
    await d.ok({ kind: "splitEven", rowId: d.row("whole-foods"), people: [ME, d.person("jordan")] });
    const owing = homeView(await d.view(), DECEMBER, TODAY).owing;
    expect(owing.length).toBeGreaterThan(0);
    const jordan = owing.find((p) => p.person === d.person("jordan"));
    expect(jordan, "Jordan owes you for Whole Foods").toBeDefined();
    expect(jordan?.venmoHandle).toBeNull();
    expect(owing.find((p) => p.person === d.person("sam"))?.venmoHandle).toBe("sam-park-example");
    // People lists everyone in the same order as Home: most owed first.
    const listed = peopleList(await d.state()).people.filter((p) => p.owesYou > 0);
    expect(listed.map((p) => p.person)).toEqual(owing.map((p) => p.person));
    expect(listed.length).toBeGreaterThan(1);
  });
});
