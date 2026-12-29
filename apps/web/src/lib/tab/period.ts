/**
 * The period Home shows: a month, a quarter, a year or a custom range, kept
 * in the address (`?p=quarter&from=2026-10-01`) so Back and a shared link land
 * on the same numbers. Calendar days only (`YYYY-MM-DD`, New York time); no
 * money here.
 */
import { isLocalDate, type LocalDate } from "@tab/ledger";

export type PeriodKind = "month" | "quarter" | "year" | "custom";

export interface Period {
  kind: PeriodKind;
  /** First day, included. */
  from: LocalDate;
  /** Last day, included. */
  to: LocalDate;
}

export const periodKinds: { value: PeriodKind; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
  { value: "custom", label: "Custom" },
];

const parts = (day: LocalDate) => day.split("-").map(Number) as [number, number, number];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => {
  // Date.UTC rolls months and days over (month 13 → January next year), with whole numbers only.
  const date = new Date(Date.UTC(y, m - 1, d));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};
const lastDay = (y: number, m: number) => ymd(y, m + 1, 0);
const addDays = (day: LocalDate, n: number) => {
  const [y, m, d] = parts(day);
  return ymd(y, m, d + n);
};
const daysBetween = (a: LocalDate, b: LocalDate) => {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
};

/** The month, quarter or year that holds `day`. */
export function periodAround(kind: Exclude<PeriodKind, "custom">, day: LocalDate): Period {
  const [y, m] = parts(day);
  if (kind === "year") return { kind, from: `${y}-01-01`, to: `${y}-12-31` };
  const first = kind === "quarter" ? Math.floor((m - 1) / 3) * 3 + 1 : m;
  const last = kind === "quarter" ? first + 2 : m;
  return { kind, from: `${y}-${pad(first)}-01`, to: lastDay(y, last) };
}

const isDay = (value: string | null): value is LocalDate => value !== null && isLocalDate(value);

/** The period in the address; this month (by `today`) when it names none or names one that isn't a real day. */
export function periodFrom(params: URLSearchParams, today: LocalDate): Period {
  const kind = periodKinds.find((k) => k.value === params.get("p"))?.value ?? "month";
  const from = params.get("from");
  const to = params.get("to");
  if (kind === "custom") {
    if (!isDay(from) || !isDay(to)) return periodAround("month", today);
    return from <= to ? { kind, from, to } : { kind, from: to, to: from };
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

/** The period before (−1) or after (+1): the next month, quarter or year, or a custom range of the same length. */
export function shiftPeriod(period: Period, step: -1 | 1): Period {
  if (period.kind === "custom") {
    const length = daysBetween(period.from, period.to) + 1;
    return { kind: "custom", from: addDays(period.from, step * length), to: addDays(period.to, step * length) };
  }
  const [y, m] = parts(period.from);
  const months = period.kind === "year" ? 12 : period.kind === "quarter" ? 3 : 1;
  return periodAround(period.kind, ymd(y, m + step * months, 1));
}

/** The same days seen as another kind of period (Month → the quarter that holds it; Custom keeps the days). */
export function switchPeriod(period: Period, kind: PeriodKind): Period {
  return kind === "custom" ? { ...period, kind } : periodAround(kind, period.from);
}

const monthName = (day: LocalDate, style: "long" | "short") =>
  new Intl.DateTimeFormat("en-US", { month: style, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const shortDay = (day: LocalDate) => `${monthName(day, "short")} ${parts(day)[2]}`;

/** "December 2026", "Oct – Dec 2026", "2026", "Nov 15 – Dec 10, 2026". */
export function periodLabel(period: Period): string {
  const [fy] = parts(period.from);
  const [ty] = parts(period.to);
  switch (period.kind) {
    case "month":
      return `${monthName(period.from, "long")} ${fy}`;
    case "quarter":
      return `${monthName(period.from, "short")} – ${monthName(period.to, "short")} ${fy}`;
    case "year":
      return String(fy);
    case "custom":
      if (period.from === period.to) return `${shortDay(period.from)}, ${fy}`;
      return fy === ty
        ? `${shortDay(period.from)} – ${shortDay(period.to)}, ${fy}`
        : `${shortDay(period.from)}, ${fy} – ${shortDay(period.to)}, ${ty}`;
  }
}

/** How much of the period is before you connected: all of it, some of it, or none. */
export function beforeTab(period: Period, startDate: LocalDate): "all" | "some" | "none" {
  if (period.to < startDate) return "all";
  return period.from < startDate ? "some" : "none";
}
