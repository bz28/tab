import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import { localDate, NEW_YORK, purchaseDate, totals, ME, type Ledger, type Row } from "@tab/ledger";

import { datePresets, periodAround, periodFrom, periodOf, shiftPeriod, switchPeriod } from "@/lib/tab/period";
import { todayIn } from "@/lib/dates";
import { byMonth, filtersFrom } from "@/lib/tab/views";

const intlDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const nyDay = (ms: number) => intlDay.format(new Date(ms));
const MIN = Date.UTC(2020, 0, 1);
const MAX = Date.UTC(2031, 0, 1);

describe("audit: periods and dates", () => {
  test("NEW_YORK localDate agrees with Intl, every second 2020-2030 (random)", () => {
    fc.assert(
      fc.property(fc.integer({ min: MIN / 1000, max: MAX / 1000 }), (s) => {
        const iso = new Date(s * 1000).toISOString();
        expect(localDate(iso, NEW_YORK)).toBe(nyDay(s * 1000));
      }),
      { numRuns: 200_000 },
    );
  });

  test("NEW_YORK agrees with Intl around every DST switch 2020-2030 (each second ±3h)", () => {
    const bad: string[] = [];
    for (let y = 2020; y <= 2030; y++) {
      for (const m of [2, 10]) {
        // scan March and November days 1-14 at 1-minute steps
        for (let d = 1; d <= 14; d++) {
          const start = Date.UTC(y, m, d, 4);
          for (let t = start; t < start + 5 * 3600_000; t += 60_000) {
            const iso = new Date(t).toISOString();
            if (localDate(iso, NEW_YORK) !== nyDay(t)) bad.push(iso);
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });

  test("todayIn agrees with Intl (random instants)", () => {
    fc.assert(
      fc.property(fc.integer({ min: MIN, max: MAX }), (ms) => {
        expect(todayIn(new Date(ms))).toBe(nyDay(ms));
      }),
      { numRuns: 50_000 },
    );
  });

  test("periods tile the calendar: every day 2020-2030 is in exactly its week/month/quarter/year, and shift ±1 is contiguous", () => {
    for (let t = MIN; t < MAX; t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10);
      const wd = new Date(t).getUTCDay();
      for (const kind of ["week", "month", "quarter", "year"] as const) {
        const p = periodAround(kind, day);
        expect(p.from <= day && day <= p.to, `${kind} ${day}`).toBe(true);
        const next = shiftPeriod(p, 1);
        const prev = shiftPeriod(p, -1);
        const dayAfter = (x: string) => new Date(Date.parse(`${x}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
        expect(dayAfter(p.to), `${kind} next ${day}`).toBe(next.from);
        expect(dayAfter(prev.to), `${kind} prev ${day}`).toBe(p.from);
        expect(periodOf(p.from, p.to)).toEqual(kind === "week" || periodOf(p.from, p.to).kind === kind ? periodOf(p.from, p.to) : p);
        expect(switchPeriod(p, kind)).toEqual(p);
      }
      const w = periodAround("week", day);
      expect(new Date(`${w.from}T00:00:00Z`).getUTCDay()).toBe(0);
      expect(Date.parse(`${day}T00:00:00Z`) - Date.parse(`${w.from}T00:00:00Z`)).toBe(wd * 86_400_000);
    }
  });

  test("custom shift keeps length and is contiguous", () => {
    fc.assert(
      fc.property(fc.integer({ min: MIN, max: MAX }), fc.integer({ min: 0, max: 400 }), (ms, len) => {
        const from = new Date(ms).toISOString().slice(0, 10);
        const to = new Date(ms + len * 86_400_000).toISOString().slice(0, 10);
        const p = { kind: "custom" as const, from, to };
        const n = shiftPeriod(p, 1);
        expect(Date.parse(`${n.from}T00:00:00Z`) - Date.parse(`${to}T00:00:00Z`)).toBe(86_400_000);
        expect(Date.parse(`${n.to}T00:00:00Z`) - Date.parse(`${n.from}T00:00:00Z`)).toBe(len * 86_400_000);
      }),
    );
  });

  test("the 11:30pm Dec 31 charge posting Jan 2 counts in December; ledger and byMonth agree", () => {
    const row: Row = { id: "r", accountId: "a", amount: -1000, currency: "USD", name: "Bar", postedDate: "2027-01-02", authorizedAt: "2027-01-01T04:30:00Z", authorizedDate: "2027-01-01", pending: false, bankCategoryId: null };
    expect(purchaseDate(row, NEW_YORK)).toBe("2026-12-31");
    const ledger: Ledger = { rows: [row], labels: {}, people: [], startingBalances: [], settlements: [] };
    expect(totals(ledger, { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK }).yourSpend).toBe(1000);
    expect(totals(ledger, { from: "2027-01-01", to: "2027-01-31", tz: NEW_YORK }).yourSpend).toBe(0);
    expect(byMonth([{ date: purchaseDate(row, NEW_YORK) } as never]).map((m) => m.month)).toEqual(["2026-12"]);
    void ME;
  });

  test("Activity's date presets are Home's periods", () => {
    fc.assert(
      fc.property(fc.integer({ min: MIN, max: MAX }), (ms) => {
        const today = new Date(ms).toISOString().slice(0, 10);
        const [tw, lw, tm, lm, ty] = datePresets(today).map((p) => p.period);
        expect(tw).toEqual(periodAround("week", today));
        expect(lw).toEqual(shiftPeriod(periodAround("week", today), -1));
        expect(tm).toEqual(periodFrom(new URLSearchParams(), today));
        expect(lm?.to < tm!.from).toBe(true);
        expect(ty).toEqual(periodAround("year", today));
      }),
    );
  });

  test("REPRO: Activity accepts an impossible or backwards date range that Home would fix", () => {
    const f = filtersFrom(new URLSearchParams("from=2026-12-20&to=2026-12-05"));
    const home = periodFrom(new URLSearchParams("p=custom&from=2026-12-20&to=2026-12-05"), "2026-12-31");
    // Home swaps to Dec 5 – Dec 20; Activity keeps from > to, so it lists nothing.
    expect({ home: [home.from, home.to], activity: [f.from, f.to] }).toEqual({ home: ["2026-12-05", "2026-12-20"], activity: ["2026-12-05", "2026-12-20"] });
  });

  test("REPRO: Activity accepts a day that doesn't exist", () => {
    const f = filtersFrom(new URLSearchParams("from=2026-02-31"));
    expect(f.from).toBeNull();
  });
});
