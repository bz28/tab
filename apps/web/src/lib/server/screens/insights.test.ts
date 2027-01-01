import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { ME, totals, NEW_YORK } from "@tab/ledger";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { december, TODAY, type December } from "@/lib/server/labels/test-helpers";
import type { TabRead } from "@/lib/server/labels/read";
import { activityHref, insightsFrom, lineFilters, type InsightsLine, type InsightsView } from "@/lib/tab/insights";
import { countedHeading, placeLabel } from "@/lib/tab/home";
import { periodAround } from "@/lib/tab/period";
import { filtersFrom } from "@/lib/tab/views";

import { activityPage } from "./activity";
import { insightsView } from "./insights";
import { screenOf } from "./screens";

/**
 * Y5–Y7: every number Insights shows opens Activity listing exactly the payments that add up to it (the same count,
 * the same total, through the same read Activity's screen makes), the lines add up to Home's your spend, and the
 * line over the list names it.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);
/** December still under way: the 15th. */
const MID_DECEMBER = "2026-12-15";

/** What Activity lists for an address: how many payments, and their your spend (Activity's own read). */
function listed(tab: TabRead, href: string) {
  const query = href.slice("/activity".length);
  const page = activityPage(tab, query, 5_000);
  return { count: page.count, yourSpend: page.listed.yourSpend, heading: countedHeading(tab, filtersFrom(new URLSearchParams(query)), page.placeName) };
}

/** Every number on the screen with the address it opens, and how many payments it says are behind it (when it says). */
function numbers(view: InsightsView): { what: string; cents: number; href: string; payments?: number }[] {
  const { period, previous } = view;
  const out: { what: string; cents: number; href: string; payments?: number }[] = [
    { what: "your spend", cents: view.yourSpend, href: activityHref(period), payments: view.payments },
    { what: "the period before", cents: view.before, href: activityHref(previous) },
  ];
  const line = (l: InsightsLine, where: string) => [
    { what: `${where} ${l.name} now`, cents: l.now, href: activityHref(period, lineFilters(l)), payments: l.payments },
    { what: `${where} ${l.name} before`, cents: l.before, href: activityHref(previous, lineFilters(l)), payments: l.paymentsBefore },
  ];
  for (const l of view.lines) out.push(...line(l, "line"));
  for (const m of view.trend.months) if (m.yourSpend !== null) out.push({ what: `month ${m.month}`, cents: m.yourSpend, href: activityHref({ kind: "month", from: m.from, to: m.to }), payments: m.payments });
  for (const p of view.places) out.push({ what: `place ${p.name}`, cents: p.yourSpend, href: activityHref(period, { place: p.key }), payments: p.payments });
  const c = view.category;
  if (c) {
    const filters = lineFilters(c.line);
    out.push({ what: "the category's months", cents: c.trend.total, href: activityHref({ kind: period.kind === "year" ? "year" : "custom", from: c.trend.from, to: c.trend.to }, filters) });
    for (const s of c.subs) out.push(...line(s, "sub"));
    for (const m of c.trend.months) if (m.yourSpend !== null) out.push({ what: `category month ${m.month}`, cents: m.yourSpend, href: activityHref({ kind: "month", from: m.from, to: m.to }, filters), payments: m.payments });
    for (const p of c.places) out.push({ what: `category place ${p.name}`, cents: p.yourSpend, href: activityHref(period, { ...filters, place: p.key }), payments: p.payments });
  }
  return out;
}

describe.skipIf(!serverUrl)("Y5–Y7 Insights' numbers and the payments they open", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let d: December;
  let tab: TabRead;
  let food: string;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    d = await december(testDb.db);
    await d.addNovember();
    // Food & drink over Restaurants, Groceries and Bars; a split, a share put on you, and a payment filed under Food &
    // drink itself (not in a subcategory).
    await d.ok({ kind: "createCategory", name: "Food & drink", parentId: null, color: "amber" });
    food = (await d.state()).categories.find((c) => c.name === "Food & drink")?.id ?? "";
    for (const sub of ["restaurants", "groceries", "bars"]) await d.ok({ kind: "setParent", id: d.category(sub), parentId: food });
    await d.ok({ kind: "splitEven", rowId: d.row("tickets"), people: [ME, d.person("alex"), d.person("sam")] });
    await d.ok({ kind: "onMe", share: d.share("tickets", "sam") });
    await d.ok({ kind: "setCategory", rowId: d.row("nov-dinner"), categoryId: food });
    tab = await d.view();
  });
  afterAll(() => testDb?.drop());

  test("Y5 every number on Insights (month and year, each category opened) opens exactly the payments that add up to it", () => {
    const december2026 = periodAround("month", "2026-12-15");
    const views = [
      insightsView(tab, december2026, null, TODAY),
      insightsView(tab, periodAround("month", "2026-11-15"), null, TODAY),
      insightsView(tab, periodAround("year", "2026-06-01"), null, TODAY),
      // December on the 15th: still under way, against Nov 1–15 (Y15).
      insightsView(tab, december2026, null, MID_DECEMBER),
    ];
    expect(views[3]?.previous).toEqual({ kind: "custom", from: "2026-11-01", to: "2026-11-15" });
    // Every category opened, in December and in the year, and in December so far.
    for (const base of [views[0], views[2]]) for (const l of base?.lines ?? []) views.push(insightsView(tab, base?.period ?? december2026, l.key, TODAY));
    for (const l of views[3]?.lines ?? []) views.push(insightsView(tab, december2026, l.key, MID_DECEMBER));
    let checked = 0;
    for (const view of views) {
      for (const n of numbers(view)) {
        const list = listed(tab, n.href);
        expect(list.yourSpend, n.what).toBe(n.cents);
        if (n.payments !== undefined) expect(list.count, n.what).toBe(n.payments);
        // The line over the list names the number: your spend, of a category, a place or the whole period.
        expect(list.heading?.counted, n.what).toBe("yourSpend");
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  test("Y6 the lines add up to Home's your spend, this period and the period before; a category's subcategories to its line", () => {
    for (const [period, today] of [
      [periodAround("month", "2026-12-15"), TODAY],
      [periodAround("month", "2026-11-15"), TODAY],
      [periodAround("year", "2026-06-01"), TODAY],
      [periodAround("month", "2026-12-15"), MID_DECEMBER],
    ] as const) {
      const view = insightsView(tab, period, null, today);
      const home = (p: { from: string; to: string }) => totals(tab.state.ledger, { from: p.from, to: p.to, tz: NEW_YORK }).yourSpend;
      expect(view.yourSpend).toBe(home(period));
      expect(view.lines.reduce((a, l) => a + l.now, 0)).toBe(view.yourSpend);
      expect(view.lines.reduce((a, l) => a + l.before, 0)).toBe(home(view.previous));
      for (const l of view.lines) {
        const c = insightsView(tab, period, l.key, today).category;
        if (!c || c.subs.length === 0) continue;
        expect(c.subs.reduce((a, s) => a + s.now, 0), l.name).toBe(l.now);
        expect(c.subs.reduce((a, s) => a + s.before, 0), l.name).toBe(l.before);
      }
    }
    // Food & drink in November: Via Carota, moved to Food & drink itself, is its own line.
    const november = insightsView(tab, periodAround("month", "2026-11-15"), food, TODAY).category;
    expect(november?.subs.at(-1)).toMatchObject({ own: true, name: "Other" });
  });

  test("Y7 the address: this month by default, a week shows as its month nearest today, a category stays open in a month it has nothing in", () => {
    expect(insightsFrom(new URLSearchParams(""), "2026-12-31").period).toEqual(periodAround("month", "2026-12-31"));
    // A week shows as the month of its day closest to today (`switchPeriod`, as Home's switch lands): Nov 29 – Dec 5 is December.
    expect(insightsFrom(new URLSearchParams("p=week&from=2026-11-29"), "2026-12-31").period).toEqual(periodAround("month", "2026-12-05"));
    expect(insightsFrom(new URLSearchParams("p=week&from=2026-11-29"), "2026-11-30").period).toEqual(periodAround("month", "2026-11-30"));
    expect(insightsFrom(new URLSearchParams("p=year&from=2025-03-01&c=abc"), "2026-12-31")).toEqual({ period: periodAround("year", "2025-03-01"), category: "abc" });
    const empty = insightsView(tab, periodAround("month", "2026-03-15"), food, TODAY);
    expect(empty.category?.line).toMatchObject({ now: 0, before: 0, name: "Food & drink" });
    // A month still to come, and months before your first payment, have no bar (and aren't in the average).
    const year = insightsView(tab, periodAround("year", "2026-06-01"), null, TODAY).trend;
    expect(year.months.find((m) => m.month === "2026-01")?.yourSpend).toBeNull();
    expect(year.averageOver).toBe(year.months.filter((m) => m.yourSpend !== null).length);
  });

  test("Y15 early in a month, Insights compares it with the same days of last month, in New York's today, lines and all", () => {
    // Jan 1, 2027: January so far against Dec 1, never all of December.
    const january = insightsView(tab, periodAround("month", "2027-01-01"), null, "2027-01-01");
    expect(january.soFar).toBe(true);
    expect(january.previous).toEqual({ kind: "custom", from: "2026-12-01", to: "2026-12-01" });
    const home = (p: { from: string; to: string }) => totals(tab.state.ledger, { from: p.from, to: p.to, tz: NEW_YORK }).yourSpend;
    expect(january.before).toBe(home({ from: "2026-12-01", to: "2026-12-01" }));
    expect(january.before).not.toBe(home(periodAround("month", "2026-12-01")));
    expect(january.lines.reduce((a, l) => a + l.before, 0)).toBe(january.before);
    // December on its last day is whole: against all of November. So is a month gone by, whatever day it is.
    expect(insightsView(tab, periodAround("month", "2026-12-01"), null, "2026-12-31")).toMatchObject({ soFar: false, previous: periodAround("month", "2026-11-01") });
    expect(insightsView(tab, periodAround("month", "2026-12-01"), null, "2027-01-01")).toMatchObject({ soFar: false, previous: periodAround("month", "2026-11-01") });
    // A year under way: Jan 1 against Jan 1 of last year.
    expect(insightsView(tab, periodAround("year", "2027-01-01"), null, "2027-01-01").previous).toEqual({ kind: "custom", from: "2026-01-01", to: "2026-01-01" });
    // The month is drawn, but not averaged (a day isn't a month), and isn't compared with the average yet.
    const trend = january.trend;
    expect(trend.months.at(-1)).toMatchObject({ month: "2027-01", yourSpend: 0 });
    expect(trend.averageOver).toBe(trend.months.filter((m) => m.yourSpend !== null && m.month !== "2027-01").length);
    expect(trend.vsAverage).toBeNull();
  });

  test("Y16 a month's chart is the twelve months up to it, not its calendar year; a year's is its own months", () => {
    const january = insightsView(tab, periodAround("month", "2027-01-01"), null, "2027-01-01").trend;
    expect(january.months.map((m) => m.month)).toEqual([
      "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01",
    ]);
    expect({ from: january.from, to: january.to }).toEqual({ from: "2026-02-01", to: "2027-01-31" });
    // Two months of history show on Jan 1: November and December.
    const december = january.months.find((m) => m.month === "2026-12");
    expect(december?.yourSpend).toBe(totals(tab.state.ledger, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK }).yourSpend);
    expect(january.average).not.toBeNull();
    const year = insightsView(tab, periodAround("year", "2027-01-01"), null, "2027-01-01").trend;
    expect({ from: year.from, to: year.to }).toEqual({ from: "2027-01-01", to: "2027-12-31" });
    // A category's chart follows the same rule.
    const food2027 = insightsView(tab, periodAround("month", "2027-01-01"), food, "2027-01-01").category?.trend;
    expect(food2027?.months[0]?.month).toBe("2026-02");
  });
});

describe.skipIf(!serverUrl)("Y14 a place Insights lists is named the same on the payments it opens, in any period", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let tab: TabRead;

  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    const d = await december(testDb.db);
    // The same coffee shop, written one way a year ago and another way now.
    await d.arrive({ amount: -650, name: "BLUE BOTTLE COFFEE", bankCategory: "FOOD_AND_DRINK", date: "2025-12-10" });
    const now = await d.arrive({ amount: -700, name: "Blue Bottle Coffee", bankCategory: "FOOD_AND_DRINK", date: "2026-12-11" });
    // Out of To review, so no screen holds it just for being in the queue: only your whole history names the place.
    await d.ok({ kind: "review", rowId: now });
    tab = await d.view();
  });
  afterAll(() => testDb?.drop());

  test("Y14 2025's Blue Bottle is \"Blue Bottle Coffee\" on Insights and on the line over its payments, though 2025 only wrote it in capitals", () => {
    const year = periodAround("year", "2025-06-01");
    const place = insightsView(tab, year, null, TODAY).places.find((p) => p.key === "blue bottle coffee");
    expect(place?.name).toBe("Blue Bottle Coffee");
    // What the browser gets for that list (Activity's view: 2025's row, not 2026's) and says over it and on its chip.
    const query = activityHref(year, { place: place?.key ?? "" }).slice("/activity".length);
    const view = screenOf(tab, { screen: "activity", query, rows: 150, beside: null }, TODAY);
    // 2025's row itself reads "Blue Bottle Coffee" too: a name the bank shouts is read as a person writes it (X11).
    expect(view.rows.filter((r) => r.row.name === "Blue Bottle Coffee")).toHaveLength(1);
    expect(view.activity?.count).toBe(1);
    expect(view.activity?.placeName).toBe("Blue Bottle Coffee");
    expect(countedHeading(view, filtersFrom(new URLSearchParams(query)), view.activity?.placeName ?? null)?.title).toBe("Blue Bottle Coffee in 2025");
    expect(placeLabel(view.activity, place?.key ?? "")).toBe("Blue Bottle Coffee");
  });
});
