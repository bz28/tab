import { createTestDatabase, testDatabaseUrl } from "@tab/db/testing";
import { rowTotals, type Cents, type LocalDate } from "@tab/ledger";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { todayIn } from "@/lib/dates";
import type { SourceRow } from "@/lib/labels/state";
import type { TabRead } from "@/lib/server/labels/read";
import { december } from "@/lib/server/labels/test-helpers";
import { periodFilters } from "@/lib/tab/home";
import { datePresets, periodFrom, periodKinds, shiftPeriod, switchPeriod, type Period } from "@/lib/tab/period";
import { filtersToQuery } from "@/lib/tab/views";

import { activityPage, filterRows } from "./activity";
import { homeView } from "./home";

/**
 * T7: a period shows exactly its payments, whatever the clock. At random moments (and at the edges: 9pm New York on
 * Dec 31, already Jan 1 in UTC; Sunday midnight; a month's last minute; the clocks changing), with the made-up
 * December's rows re-dated at random around that moment (a purchase time in any offset, a purchase day only, or only
 * the day the bank posted it), every period Home and Activity offer from today (Week, Month, Quarter and Year from
 * this month, their arrows, Activity's presets) lists every payment that falls inside it, and none that doesn't;
 * Home's recent rows, Activity's months and Home's numbers add up over exactly those.
 *
 * What's "inside" is worked out here on its own, with `Intl` in America/New_York and plain calendar arithmetic, not
 * with the app's own period or date code, so the two check each other.
 */

const serverUrl = testDatabaseUrl(process.env.TEST_DATABASE_URL);

const nyDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
/** The day a row counts on, worked out on its own: its purchase time's day in New York, else its purchase day, else the day it posted. */
const oracleDay = (row: SourceRow): LocalDate => (row.authorizedAt ? nyDay.format(new Date(row.authorizedAt)) : (row.authorizedDate ?? row.postedDate));

const utcDay = (day: LocalDate) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** This week, month, quarter and year around `today`, in plain calendar arithmetic (a week runs Sunday to Saturday). */
function oraclePeriods(today: LocalDate): Record<"week" | "month" | "quarter" | "year", { from: LocalDate; to: LocalDate }> {
  const t = utcDay(today);
  const sunday = t - new Date(t).getUTCDay() * 86_400_000;
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const q = Math.floor((m - 1) / 3) * 3;
  return {
    week: { from: iso(sunday), to: iso(sunday + 6 * 86_400_000) },
    month: { from: iso(Date.UTC(y, m - 1, 1)), to: iso(Date.UTC(y, m, 0)) },
    quarter: { from: iso(Date.UTC(y, q, 1)), to: iso(Date.UTC(y, q + 3, 0)) },
    year: { from: `${y}-01-01`, to: `${y}-12-31` },
  };
}

const at = (s: string) => Date.parse(s);
/** Moments at the edges of a day, a week, a month, a year and the clocks changing, in New York. */
const EDGES = [
  "2027-01-01T02:00:00Z", // Thu Dec 31, 2026, 9pm New York: already Jan 1 in UTC (the reported moment)
  "2027-01-01T04:59:59Z", // Dec 31, 11:59:59pm New York
  "2027-01-01T05:00:00Z", // Jan 1, 2027, midnight New York
  "2026-12-27T04:59:59Z", // Sat Dec 26, 11:59:59pm
  "2026-12-27T05:00:00Z", // Sun Dec 27, midnight: a new week
  "2026-12-01T04:59:59Z", // Nov 30, 11:59:59pm: a month's last second
  "2026-12-01T05:00:00Z", // Dec 1, midnight
  "2026-11-01T05:59:59Z", // Nov 1, 1:59:59am EDT, just before the clocks go back
  "2026-11-01T06:00:00Z", // Nov 1, 1am EST, just after
  "2027-03-14T06:59:59Z", // Mar 14, 1:59:59am EST, just before the clocks go forward
  "2027-03-14T07:00:00Z", // Mar 14, 3am EDT
].map(at);
const moment = fc.oneof(fc.constantFrom(...EDGES), fc.integer({ min: at("2026-10-01T00:00:00Z"), max: at("2027-04-30T00:00:00Z") }));

/** How a row is dated: a purchase time (in UTC or with New York's offset), a purchase day only, or only the day it posted. */
const dating = fc.record({
  minutes: fc.oneof(fc.integer({ min: -60 * 24 * 100, max: 60 * 24 * 10 }), fc.integer({ min: -60 * 24 * 8, max: 60 * 24 * 2 })),
  kind: fc.constantFrom("timeUtc", "timeOffset", "day", "posted"),
  posts: fc.integer({ min: 0, max: 4 }),
});
type Dating = typeof dating extends fc.Arbitrary<infer T> ? T : never;

function redate(row: SourceRow, now: number, d: Dating): SourceRow {
  const when = now + d.minutes * 60_000;
  const { authorizedAt: _at, authorizedDate: _day, ...rest } = row;
  const posted = iso(when + d.posts * 86_400_000);
  switch (d.kind) {
    case "timeUtc":
      return { ...rest, authorizedAt: new Date(when).toISOString(), authorizedDate: nyDay.format(new Date(when)), postedDate: posted };
    case "timeOffset": {
      // The same moment written with New York's winter offset (−05:00), as a bank may send it.
      const local = new Date(when - 5 * 3_600_000).toISOString().slice(0, 19);
      return { ...rest, authorizedAt: `${local}-05:00`, authorizedDate: nyDay.format(new Date(when)), postedDate: posted };
    }
    case "day":
      return { ...rest, authorizedDate: nyDay.format(new Date(when)), postedDate: posted };
    case "posted":
      return { ...rest, postedDate: nyDay.format(new Date(when)) };
  }
}

/** Your whole state with every row re-dated: the ledger's rows and the screens' rows alike. */
function redated(tab: TabRead, now: number, datings: Dating[]): TabRead {
  const byId = new Map(tab.state.ledger.rows.map((r, i) => [r.id, redate(r, now, datings[i % datings.length] ?? { minutes: 0, kind: "posted", posts: 0 })]));
  return {
    ...tab,
    state: { ...tab.state, ledger: { ...tab.state.ledger, rows: tab.state.ledger.rows.map((r) => byId.get(r.id) ?? r) } },
    rows: tab.rows.map((v) => ({ ...v, row: byId.get(v.row.id) ?? v.row })),
  };
}

describe.skipIf(!serverUrl)("T7 a period shows exactly its payments, whatever the clock", () => {
  let testDb: Awaited<ReturnType<typeof createTestDatabase>>;
  let base: TabRead;
  beforeAll(async () => {
    testDb = await createTestDatabase(serverUrl ?? "");
    const d = await december(testDb.db);
    await d.addNovember();
    base = await d.view();
  }, 120_000);
  afterAll(async () => {
    await testDb?.drop();
  });

  test("T7 every period offered from today lists every payment inside it and none outside, at random clocks and at the edges", async () => {
    await fc.assert(
      fc.property(moment, fc.array(dating, { minLength: 1, maxLength: 40 }), (now, datings) => {
        const tab = redated(base, now, datings);
        const today = todayIn(new Date(now));
        expect(today).toBe(nyDay.format(new Date(now)));
        const expected = oraclePeriods(today);

        // Home with no period in the address is this month; its Week, Month, Quarter and Year are the ones around today.
        const home = periodFrom(new URLSearchParams(), today);
        const offered: Period[] = [home];
        for (const { value: kind } of periodKinds) {
          const p = switchPeriod(home, kind, today);
          if (kind !== "custom") expect({ from: p.from, to: p.to }).toEqual(expected[kind]);
          offered.push(p, shiftPeriod(p, -1));
          // And back again from that kind: still around today.
          for (const k of ["week", "month", "quarter", "year"] as const) expect({ from: switchPeriod(p, k, today).from }).toEqual({ from: expected[k].from });
        }
        // Activity's presets are the same periods.
        const presets = Object.fromEntries(datePresets(today).map((x) => [x.label, x.period]));
        expect(presets["This week"]).toMatchObject(expected.week);
        expect(presets["This month"]).toMatchObject(expected.month);
        expect(presets["This year"]).toMatchObject(expected.year);
        offered.push(...Object.values(presets));

        for (const period of offered) {
          const inside = tab.state.ledger.rows.filter((r) => !r.removed && oracleDay(r) >= period.from && oracleDay(r) <= period.to);
          const ids = inside.map((r) => r.id).sort();
          // Activity's list for the period: exactly those payments.
          expect(filterRows(tab, periodFilters(period)).map((v) => v.row.id).sort()).toEqual(ids);
          const page = activityPage(tab, filtersToQuery(periodFilters(period)), 500);
          expect(page.ids.slice().sort()).toEqual(ids);
          for (const m of page.months) expect(m.month >= period.from.slice(0, 7) && m.month <= period.to.slice(0, 7)).toBe(true);
          // Home for the period: its recent rows are from it, and its numbers add up exactly its payments.
          const view = homeView(tab, period, today);
          for (const v of view.recent) expect(ids).toContain(v.row.id);
          const sum = (pick: (t: ReturnType<typeof rowTotals>) => Cents) => inside.reduce((n, r) => n + pick(rowTotals(tab.state.ledger, r)), 0);
          expect(view.totals.yourSpend).toBe(sum((t) => t.yourSpend));
          expect(view.totals.totalPaid).toBe(sum((t) => t.totalPaid));
          expect(view.totals.paidForOthers).toBe(sum((t) => t.paidForOthers));
        }
      }),
      { numRuns: 150 },
    );
  });
});
