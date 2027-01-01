import * as fc from "fast-check";
import { describe, expect, test } from "vitest";

import {
  applyRefund,
  averageCents,
  byCategory,
  byCategoryGroup,
  byMonth,
  byPlace,
  comparedRange,
  compareSpend,
  leadingChange,
  ME,
  NEW_YORK,
  onMe,
  placeNameOf,
  rowTotals,
  percentTenths,
  sameDayEarlier,
  spendGroups,
  splitEven,
  sum,
  totals,
  UNCATEGORIZED,
  yourSpendBy,
  type Ledger,
  type Range,
  type RowType,
} from "../src";
import { ledgerOf, must, row } from "./helpers";

/**
 * Y. Insights: every breakdown of your spend (by category, by Home's groups, by
 * place, by month) adds up to the range's your spend exactly, and each part is
 * the rows behind it.
 */

const PARENT_OF = { restaurants: "food", coffee: "food", rides: "transport" };
const CATEGORIES = ["food", "restaurants", "coffee", "transport", "rides", "fun", null] as const;
const NAMES = ["Blue Bottle Coffee", "BLUE BOTTLE  COFFEE ", "Uber", "uber", "Via Carota", "Con Edison"];
const TYPES: RowType[] = ["Spending", "Spending", "Spending", "Refund", "Income", "Transfer", "Payback"];
const PEOPLE = [ME, "alex", "sam", "jordan"];

const day = fc
  .record({ m: fc.constantFrom("2026-10", "2026-11", "2026-12", "2027-01"), d: fc.integer({ min: 1, max: 28 }) })
  .map(({ m, d }) => `${m}-${String(d).padStart(2, "0")}`);

const rowSpec = fc.record({
  amount: fc.integer({ min: 1, max: 200_000 }),
  out: fc.boolean(),
  day,
  name: fc.constantFrom(...NAMES),
  category: fc.constantFrom(...CATEGORIES),
  type: fc.constantFrom(...TYPES),
  split: fc.option(fc.subarray(PEOPLE, { minLength: 1 }), { nil: undefined }),
  onMe: fc.option(fc.integer({ min: 1, max: 50_000 }), { nil: undefined }),
  pending: fc.boolean(),
  removed: fc.boolean(),
  added: fc.boolean(),
  // An instant near midnight, so New York's day differs from the posted one.
  late: fc.boolean(),
});

/** A random ledger of purchases, refunds, income, transfers and paybacks over four months, split, put on you, pending, removed and added by hand. */
const ledger = fc.array(rowSpec, { minLength: 0, maxLength: 40 }).map((specs): Ledger => {
  const rows = specs.map((s, i) =>
    row({
      id: `r${i}`,
      amount: s.out ? -s.amount : s.amount,
      postedDate: s.day,
      ...(s.late ? { authorizedAt: `${s.day}T03:30:00Z` } : {}),
      name: s.name,
      bankCategoryId: s.category,
      pending: s.pending && !s.removed,
      ...(s.removed ? { removed: true } : {}),
      ...(s.added ? { added: { how: "cash" } } : {}),
    }),
  );
  let l = ledgerOf(rows);
  specs.forEach((s, i) => {
    const id = `r${i}`;
    if (s.split) {
      const r = splitEven(l, id, s.split);
      if (r.ok) l = r.value.ledger;
    }
    const labels = l.labels[id];
    const type = s.type === "Refund" && s.out ? "Spending" : s.type;
    if (labels) l = { ...l, labels: { ...l.labels, [id]: { ...labels, type } } };
    else if (type !== "Spending") l = { ...l, labels: { ...l.labels, [id]: { type, categoryId: s.category, mode: "even", shares: [{ person: ME, amount: rows[i]?.amount ?? 0 }] } } };
    const other = l.labels[id]?.shares.find((x) => x.person !== ME);
    if (s.onMe && other) {
      const r = onMe(l, { rowId: id, person: other.person }, Math.min(s.onMe, -other.amount));
      if (r.ok) l = r.value;
    }
  });
  return l;
});

const range = fc.oneof(
  fc.constant<Range>({ tz: NEW_YORK }),
  fc.constant<Range>({ from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK }),
  fc.constant<Range>({ from: "2026-11-01", to: "2026-11-30", tz: NEW_YORK }),
  fc.constant<Range>({ from: "2026-01-01", to: "2026-12-31", tz: NEW_YORK }),
  fc.tuple(day, day).map(([a, b]): Range => ({ from: a < b ? a : b, to: a < b ? b : a, tz: NEW_YORK })),
);

const keys = [byCategory, byCategoryGroup(PARENT_OF), byPlace, byMonth(NEW_YORK)];

describe("Y. Insights", () => {
  test("Y1 every breakdown of your spend (category, group, place, month) adds up to the range's your spend, and its payments are the rows adding to it", async () => {
    await fc.assert(
      fc.property(ledger, range, (l, r) => {
        const t = totals(l, r);
        const counted = l.rows.filter((x) => !x.removed && rowTotals(l, x).yourSpend !== 0 && totals(l, { ...r, rows: new Set([x.id]) }).yourSpend !== 0);
        for (const key of keys) {
          const parts = yourSpendBy(l, r, key);
          expect(sum(parts.map((p) => p.yourSpend))).toBe(t.yourSpend);
          expect(sum(parts.map((p) => p.payments))).toBe(counted.length);
          // Each part is exactly the rows behind it: their totals, added up by the ledger, are the part.
          for (const p of parts) {
            const ids = new Set(counted.filter((x) => key(x, rowTotals(l, x).categoryId) === p.key).map((x) => x.id));
            expect(ids.size).toBe(p.payments);
            expect(totals(l, { ...r, rows: ids }).yourSpend).toBe(p.yourSpend);
          }
          // Biggest first, never tied.
          expect(parts.map((p) => p.yourSpend)).toEqual(parts.map((p) => p.yourSpend).sort((a, b) => b - a));
        }
        // By category is the totals' own by-category; by group is Home's bar, all of it.
        const cats = Object.fromEntries(yourSpendBy(l, r, byCategory).map((p) => [p.key, p.yourSpend]));
        expect(cats).toEqual(t.yourSpendByCategory);
        const bar = spendGroups(t.yourSpendByCategory, PARENT_OF, 99);
        const groups = yourSpendBy(l, r, byCategoryGroup(PARENT_OF));
        expect(sum(bar.groups.map((g) => g.yourSpend)) + bar.other).toBe(sum(groups.map((g) => g.yourSpend)));
      }),
      { numRuns: 2_000 },
    );
  }, 120_000);

  test("Y2 this month against last: every category in either, the nows add up to this month and the befores to last month", async () => {
    await fc.assert(
      fc.property(ledger, (l) => {
        const dec = { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK };
        const nov = { from: "2026-11-01", to: "2026-11-30", tz: NEW_YORK };
        const key = byCategoryGroup(PARENT_OF);
        const rows = compareSpend(yourSpendBy(l, dec, key), yourSpendBy(l, nov, key));
        expect(sum(rows.map((x) => x.now))).toBe(totals(l, dec).yourSpend);
        expect(sum(rows.map((x) => x.before))).toBe(totals(l, nov).yourSpend);
        for (const x of rows) expect(x.change).toBe(x.now - x.before);
        expect(new Set(rows.map((x) => x.key)).size).toBe(rows.length);
        // The lead moves the way the whole moved, and is the biggest such move.
        const lead = leadingChange(rows);
        const whole = totals(l, dec).yourSpend - totals(l, nov).yourSpend;
        if (whole === 0) expect(lead).toBeNull();
        if (lead) {
          expect(Math.sign(lead.part.change)).toBe(Math.sign(whole));
          for (const x of rows) if (Math.sign(x.change) === Math.sign(whole)) expect(Math.abs(x.change) <= Math.abs(lead.part.change)).toBe(true);
          expect(lead.mostOf).toBe(Math.abs(lead.part.change) * 2 > Math.abs(whole) && Math.abs(lead.part.change) <= Math.abs(whole));
        }
      }),
      { numRuns: 2_000 },
    );
  }, 120_000);

  test("Y3 the worked example: December against November, Travel gone, a split, a refund, a new category", () => {
    let l = ledgerOf([
      row({ id: "rent", amount: -240_000, postedDate: "2026-12-01", name: "Bilt Rent", bankCategoryId: "rent" }),
      row({ id: "nov-rent", amount: -240_000, postedDate: "2026-11-01", name: "Bilt Rent", bankCategoryId: "rent" }),
      row({ id: "dinner", amount: -9_000, postedDate: "2026-12-10", name: "Via Carota", bankCategoryId: "restaurants" }),
      row({ id: "coffee", amount: -650, postedDate: "2026-12-11", name: "Blue Bottle Coffee", bankCategoryId: "coffee" }),
      row({ id: "coffee2", amount: -650, postedDate: "2026-12-12", name: "BLUE BOTTLE COFFEE", bankCategoryId: "coffee" }),
      row({ id: "flight", amount: -48_620, postedDate: "2026-11-20", name: "Delta", bankCategoryId: "travel" }),
      row({ id: "flight-back", amount: 10_000, postedDate: "2026-11-25", name: "Delta", bankCategoryId: "travel" }),
      row({ id: "gift", amount: -4_218, postedDate: "2026-12-20", name: "Etsy", bankCategoryId: "gifts" }),
    ]);
    // Dinner split three ways: your share is $30.00.
    l = must(splitEven(l, "dinner", [ME, "alex", "sam"])).ledger;
    l = must(applyRefund(l, "flight-back", "flight")).ledger;
    const parentOf = { rent: "bills", restaurants: "food", coffee: "food" };
    const dec = { from: "2026-12-01", to: "2026-12-31", tz: NEW_YORK };
    const nov = { from: "2026-11-01", to: "2026-11-30", tz: NEW_YORK };
    const key = byCategoryGroup(parentOf);
    const rows = compareSpend(yourSpendBy(l, dec, key), yourSpendBy(l, nov, key));
    expect(rows.map((r) => [r.key, r.now, r.before, r.change])).toEqual([
      ["bills", 240_000, 240_000, 0],
      ["food", 4_300, 0, 4_300],
      ["gifts", 4_218, 0, 4_218],
      ["travel", 0, 38_620, -38_620],
    ]);
    // $2,485.18 against $2,786.20: $301.02 less; Travel's $386.20 less is the biggest change, more than all of it (Food & drink and Gifts rose): not "most of it" (Y17).
    expect(leadingChange(rows)).toMatchObject({ part: { key: "travel" }, mostOf: false });
    // Blue Bottle twice, written two ways: one place, 2 payments.
    expect(yourSpendBy(l, dec, byPlace).find((p) => p.key === "blue bottle coffee")).toEqual({ key: "blue bottle coffee", yourSpend: 1_300, payments: 2 });
    // Food's subcategories: Restaurants $30.00 (your share), Coffee $13.00.
    expect(yourSpendBy(l, dec, byCategory).filter((p) => parentOf[p.key as keyof typeof parentOf] === "food")).toEqual([
      { key: "restaurants", yourSpend: 3_000, payments: 1 },
      { key: "coffee", yourSpend: 1_300, payments: 2 },
    ]);
    expect(yourSpendBy(l, { from: "2026-11-01", to: "2026-12-31", tz: NEW_YORK }, byMonth(NEW_YORK))).toEqual([
      { key: "2026-11", yourSpend: 278_620, payments: 3 },
      { key: "2026-12", yourSpend: 248_518, payments: 5 },
    ]);
    expect(UNCATEGORIZED).toBe("uncategorized");
  });

  test("Y14 a place is named as its newest payment writes it, whatever order the rows come in", async () => {
    const rows = [
      row({ id: "b", amount: -650, postedDate: "2026-03-02", name: "BLUE BOTTLE  COFFEE" }),
      row({ id: "a", amount: -650, postedDate: "2026-12-11", name: " Blue Bottle Coffee " }),
      row({ id: "c", amount: -650, postedDate: "2026-12-11", name: "Blue bottle coffee" }),
      row({ id: "d", amount: -650, postedDate: "2026-12-30", name: "BLUE BOTTLE COFFEE", removed: true }),
    ];
    // December 11's two: the smaller id wins the tie; the removed one from the 30th never names it.
    expect(placeNameOf(rows, "blue bottle coffee", NEW_YORK)).toBe("Blue Bottle Coffee");
    await fc.assert(fc.property(fc.shuffledSubarray(rows, { minLength: rows.length }), (shuffled) => {
      expect(placeNameOf(shuffled, "blue bottle coffee", NEW_YORK)).toBe("Blue Bottle Coffee");
    }));
    expect(placeNameOf(rows, "uber", NEW_YORK)).toBeNull();
  });

  test("Y4 an average to the cent, halves away from zero, and a percent in tenths", async () => {
    expect(averageCents([])).toBeNull();
    expect(averageCents([100, 200])).toBe(150);
    expect(averageCents([1, 2])).toBe(2); // 1.5 → 2
    expect(averageCents([-1, -2])).toBe(-2);
    expect(averageCents([1, 0, 0])).toBe(0);
    expect(averageCents([4_936_887, ...Array<number>(11).fill(0)])).toBe(411_407); // $49,368.87 over 12 months: $4,114.07
    expect(percentTenths(3_041_240, 4_936_887)).toBe(616);
    expect(percentTenths(1, 0)).toBeNull();
    expect(percentTenths(1, -5)).toBeNull();
    expect(percentTenths(-500, 1000)).toBe(-500);
    await fc.assert(
      fc.property(fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 }), { minLength: 1, maxLength: 24 }), (xs) => {
        const avg = averageCents(xs) ?? 0;
        // Within half a cent of the true average, in integers: |n·avg − total| ≤ n/2.
        expect(Math.abs(avg * xs.length - sum(xs)) * 2 <= xs.length).toBe(true);
      }),
    );
  });

  test("Y17 \"most of it\" only when the category really is most of the change: more than half, never more than all of it", () => {
    const change = (key: string, c: number) => ({ key, now: 0, before: 0, change: c, payments: 0, paymentsBefore: 0 });
    // The whole change is $195.77 less; Food & drink moved $199.87 less (others $4.10 more): the biggest change, not most of it.
    expect(leadingChange([change("food", -19_987), change("bills", 410)])).toEqual({ part: change("food", -19_987), mostOf: false });
    // Exactly all of it is most of it; past half is too; half is not.
    expect(leadingChange([change("food", -19_577)])?.mostOf).toBe(true);
    expect(leadingChange([change("food", -12_000), change("travel", -7_577)])?.mostOf).toBe(true);
    expect(leadingChange([change("food", -10_000), change("travel", -10_000)])?.mostOf).toBe(false);
  });

  test("Y15 the same day earlier: a month's last day is the last day, else the day, clipped to the month", () => {
    expect(sameDayEarlier("2027-01-01", 1)).toBe("2026-12-01");
    expect(sameDayEarlier("2027-01-15", 1)).toBe("2026-12-15");
    expect(sameDayEarlier("2027-03-31", 1)).toBe("2027-02-28");
    expect(sameDayEarlier("2027-03-30", 1)).toBe("2027-02-28");
    expect(sameDayEarlier("2027-02-28", 1)).toBe("2027-01-31");
    expect(sameDayEarlier("2028-02-28", 1)).toBe("2028-01-28");
    expect(sameDayEarlier("2028-02-29", 12)).toBe("2027-02-28");
    expect(sameDayEarlier("2027-02-28", 12)).toBe("2026-02-28");
    expect(sameDayEarlier("2027-04-30", 1)).toBe("2027-03-31");
    expect(sameDayEarlier("2027-01-31", 12)).toBe("2026-01-31");
  });

  test("Y15 a month still under way is compared with the same days of last month; one that's over, or to come, with all of it", () => {
    // Jan 1: a few hours of January against Dec 1, never all of December.
    expect(comparedRange("2027-01-01", "2027-01-31", 1, "2027-01-01")).toEqual({ from: "2026-12-01", to: "2026-12-01", soFar: true });
    expect(comparedRange("2027-03-01", "2027-03-31", 1, "2027-03-30")).toEqual({ from: "2027-02-01", to: "2027-02-28", soFar: true });
    // Its last day, and any month gone by: the whole month before.
    expect(comparedRange("2026-12-01", "2026-12-31", 1, "2026-12-31")).toEqual({ from: "2026-11-01", to: "2026-11-30", soFar: false });
    expect(comparedRange("2027-02-01", "2027-02-28", 1, "2027-06-10")).toEqual({ from: "2027-01-01", to: "2027-01-31", soFar: false });
    expect(comparedRange("2027-05-01", "2027-05-31", 1, "2027-01-01")).toEqual({ from: "2027-04-01", to: "2027-04-30", soFar: false });
    // A year the same way: Jan 1 against Jan 1 of last year.
    expect(comparedRange("2027-01-01", "2027-12-31", 12, "2027-01-01")).toEqual({ from: "2026-01-01", to: "2026-01-01", soFar: true });
    expect(comparedRange("2026-01-01", "2026-12-31", 12, "2027-01-01")).toEqual({ from: "2025-01-01", to: "2025-12-31", soFar: false });
  });
});
