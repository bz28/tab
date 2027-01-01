/**
 * The period Home shows: a week, a month, a quarter, a year or a custom range,
 * kept in the address (`?p=quarter&from=2026-10-01`) so Back and a shared link
 * land on the same numbers, and the date presets Activity offers (This week,
 * Last month…): these same periods, and the last 30 days. Calendar days only
 * (`YYYY-MM-DD`, New York time); no money here. A week runs Sunday to Saturday.
 */
import { daysBetween, isLocalDate, type LocalDate } from "@tab/ledger";

import { formatMonth, formatRange, shortMonth } from "@/lib/dates";

export type PeriodKind = "week" | "month" | "quarter" | "year" | "custom";

export interface Period {
  kind: PeriodKind;
  /** First day, included. */
  from: LocalDate;
  /** Last day, included. */
  to: LocalDate;
}

export const periodKinds: { value: PeriodKind; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
  { value: "custom", label: "Custom" },
];

const parts = (day: LocalDate) => day.split("-").map(Number) as [number, number, number];
const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const ymd = (y: number, m: number, d: number) => {
  // setUTCFullYear rolls months and days over (month 13 → January next year) and, unlike Date.UTC,
  // never reads a year below 100 as the 1900s. Years are written with four digits, as LocalDate is.
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};
const lastDay = (y: number, m: number) => ymd(y, m + 1, 0);
const addDays = (day: LocalDate, n: number) => {
  const [y, m, d] = parts(day);
  return ymd(y, m, d + n);
};

const weekday = (day: LocalDate) => {
  const [y, m, d] = parts(day);
  const date = new Date(0);
  date.setUTCFullYear(y, m - 1, d);
  return date.getUTCDay();
};

/** The week (Sunday to Saturday), month, quarter or year that holds `day`. */
export function periodAround(kind: Exclude<PeriodKind, "custom">, day: LocalDate): Period {
  if (kind === "week") {
    const from = addDays(day, -weekday(day));
    return { kind, from, to: addDays(from, 6) };
  }
  const [y, m] = parts(day);
  const first = kind === "year" ? 1 : kind === "quarter" ? Math.floor((m - 1) / 3) * 3 + 1 : m;
  const last = kind === "year" ? 12 : kind === "quarter" ? first + 2 : m;
  return { kind, from: ymd(y, first, 1), to: lastDay(y, last) };
}

const isDay = (value: string | null): value is LocalDate => value !== null && isLocalDate(value);

/**
 * Days from the address, the one reader Home's custom period and Activity's dates share: each end a real day or
 * none ("2026-02-31" is none), and the earlier day first, whichever order they came in (the Dates sheet takes
 * either).
 */
export function dayRange(from: string | null, to: string | null): { from: LocalDate | null; to: LocalDate | null } {
  const a = isDay(from) ? from : null;
  const b = isDay(to) ? to : null;
  return a !== null && b !== null && b < a ? { from: b, to: a } : { from: a, to: b };
}

/** The period in the address; this month (by `today`) when it names none or names one that isn't a real day. */
export function periodFrom(params: URLSearchParams, today: LocalDate): Period {
  const kind = periodKinds.find((k) => k.value === params.get("p"))?.value ?? "month";
  const from = params.get("from");
  if (kind === "custom") {
    const days = dayRange(from, params.get("to"));
    return days.from !== null && days.to !== null ? { kind, from: days.from, to: days.to } : periodAround("month", today);
  }
  return periodAround(kind, isDay(from) ? from : today);
}

/** The address of a period: none for this month, so the plain Home link is this month. */
export function periodHref(period: Period, today: LocalDate): string {
  if (period.kind === "month" && period.from === periodAround("month", today).from) return "/";
  const params = new URLSearchParams({ p: period.kind, from: period.from });
  if (period.kind === "custom") params.set("to", period.to);
  return `/?${params.toString()}`;
}

/** The period before (−1) or after (+1): the next week, month, quarter or year, or a custom range of the same length. */
export function shiftPeriod(period: Period, step: -1 | 1): Period {
  if (period.kind === "week") return periodAround("week", addDays(period.from, step * 7));
  if (period.kind === "custom") {
    const length = daysBetween(period.from, period.to) + 1;
    return { kind: "custom", from: addDays(period.from, step * length), to: addDays(period.to, step * length) };
  }
  const [y, m] = parts(period.from);
  const months = period.kind === "year" ? 12 : period.kind === "quarter" ? 3 : 1;
  return periodAround(period.kind, ymd(y, m + step * months, 1));
}

/** The period these days are: a whole week, month, quarter or year when they're exactly one, else a custom range. */
export function periodOf(from: LocalDate, to: LocalDate): Period {
  for (const kind of ["week", "month", "quarter", "year"] as const) {
    const p = periodAround(kind, from);
    if (p.from === from && p.to === to) return p;
  }
  return { kind: "custom", from, to };
}

/**
 * The day in `period` closest to `today`: today itself while the period holds it, else the period's last day (a period
 * gone by) or its first (one to come). Where a switch of kind lands, so Week from this month is this week.
 */
export const dayNearest = (period: Period, today: LocalDate): LocalDate =>
  today < period.from ? period.from : today > period.to ? period.to : today;

/**
 * The same days seen as another kind of period, around the day in them closest to today (`dayNearest`): Week from
 * this month is this week (never the month's first week), Month from this quarter is this month, and Week from
 * November is its last week. Custom keeps the days.
 */
export function switchPeriod(period: Period, kind: PeriodKind, today: LocalDate): Period {
  return kind === "custom" ? { ...period, kind } : periodAround(kind, dayNearest(period, today));
}

/** "Dec 27, 2026 – Jan 2, 2027", "December 2026", "Oct – Dec 2026", "2026", "Nov 15 – Dec 10, 2026": a period always names its year. */
export function periodLabel(period: Period): string {
  switch (period.kind) {
    case "month":
      return formatMonth(period.from);
    case "quarter":
      return `${shortMonth(period.from)} – ${shortMonth(period.to)} ${parts(period.from)[0]}`;
    case "year":
      return String(parts(period.from)[0]);
    case "week":
    case "custom":
      return formatRange(period.from, period.to, null);
  }
}

/** How many days "Last 30 days" covers, today included. */
const RECENT_DAYS = 30;

/**
 * Activity's quick date ranges: the same periods as Home's (this and last week, this and last month, this and last
 * year), and the last 30 days, today included (Dec 2 – Dec 31 on Dec 31).
 */
export function datePresets(today: LocalDate): { label: string; period: Period }[] {
  return [
    { label: "This week", period: periodAround("week", today) },
    { label: "Last week", period: shiftPeriod(periodAround("week", today), -1) },
    { label: "Last 30 days", period: { kind: "custom", from: addDays(today, -(RECENT_DAYS - 1)), to: today } },
    { label: "This month", period: periodAround("month", today) },
    { label: "Last month", period: shiftPeriod(periodAround("month", today), -1) },
    { label: "This year", period: periodAround("year", today) },
    { label: "Last year", period: shiftPeriod(periodAround("year", today), -1) },
  ];
}

/**
 * The preset these days are, if any. A calendar period wins over Last 30 days when both are the same days (on Nov 30,
 * Last 30 days is all of November): it's named This month, as Home names it.
 */
export function presetFor(from: LocalDate | null, to: LocalDate | null, today: LocalDate): { label: string; period: Period } | undefined {
  const same = datePresets(today).filter((p) => p.period.from === from && p.period.to === to);
  return same.find((p) => p.period.kind !== "custom") ?? same[0];
}

/**
 * What Home calls a period: the name Activity's date chips give the same days ("This week", "Last week", "This month",
 * "This year": `presetFor`), with the dates on a second line ("December 2026"); a period no chip names (a quarter,
 * a month long gone) is its dates alone.
 */
export function periodTitle(period: Period, today: LocalDate): { name: string | null; dates: string } {
  return { name: presetFor(period.from, period.to, today)?.label ?? null, dates: periodLabel(period) };
}

/** A range in words: its preset's name when it's one ("Last month"), else its days ("Nov 3 – Nov 28"). */
export function rangeWords(from: LocalDate | null, to: LocalDate | null, today: LocalDate): string {
  const thisYear = today.slice(0, 4);
  if (from && to) return presetFor(from, to, today)?.label ?? formatRange(from, to, thisYear);
  if (from) return `From ${formatRange(from, from, thisYear)}`;
  return to ? `Up to ${formatRange(to, to, thisYear)}` : "Any time";
}

/** How much of the period is before your start date (a week before you connected): all of it, some of it, or none. */
export function beforeTab(period: Period, startDate: LocalDate): "all" | "some" | "none" {
  if (period.to < startDate) return "all";
  return period.from < startDate ? "some" : "none";
}
