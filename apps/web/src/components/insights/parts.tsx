"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { MerchantTile } from "@/components/avatar";
import { categoryColorClass, CategoryDot } from "@/components/category-dot";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { formatRange, monthName, shortMonth } from "@/lib/dates";
import type { CategoryColor } from "@/lib/labels/state";
import { formatCents } from "@/lib/money";
import { activityHref, changeWords, insightsHref, insightsKinds, percentWords, trendLabel, type InsightsLine, type InsightsPlace, type InsightsTrend } from "@/lib/tab/insights";
import { periodLabel, shiftPeriod, switchPeriod, type Period } from "@/lib/tab/period";
import type { Filters } from "@/lib/tab/views";
import { cn } from "@/lib/utils";
import { countOf } from "@/lib/counts";

/** A section's heading: small caps, with an optional note on the right. */
export function SectionHeading({ id, children, aside }: { id: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">
        {children}
      </h2>
      {aside && <span className="shrink-0 text-caption whitespace-nowrap text-muted-foreground">{aside}</span>}
    </div>
  );
}

/** ‹ December 2026 ›, and Month · Year. `category` stays open as you move. */
export function InsightsPeriodBar({ period, today, category }: { period: Period; today: string; category: string | null }) {
  const unit = period.kind === "year" ? "year" : "month";
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="-ml-2 flex items-center gap-1">
        <Button asChild variant="ghost" size="icon">
          <Link href={insightsHref(shiftPeriod(period, -1), today, category)} aria-label={`Previous ${unit}`} data-testid="insights-previous">
            <ChevronLeft className="size-5" aria-hidden />
          </Link>
        </Button>
        <h2 data-testid="insights-period" className="min-w-0 text-title font-semibold tabular-nums">
          {periodLabel(period)}
        </h2>
        <Button asChild variant="ghost" size="icon">
          <Link href={insightsHref(shiftPeriod(period, 1), today, category)} aria-label={`Next ${unit}`} data-testid="insights-next">
            <ChevronRight className="size-5" aria-hidden />
          </Link>
        </Button>
      </div>
      <nav aria-label="Period" className="flex rounded-xl bg-secondary p-[3px]">
        {insightsKinds.map((k) => {
          const on = period.kind === k.value;
          return (
            <Link
              key={k.value}
              href={insightsHref(switchPeriod(period, k.value, today), today, category)}
              aria-current={on ? "page" : undefined}
              className={cn(
                "tap flex h-9 items-center rounded-[9px] px-4 text-caption transition-colors",
                on ? "bg-card font-semibold text-foreground shadow-xs" : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              {k.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/**
 * What a column or a key calls a period: "December" for a month, "2026" for a year, and days (the same days of a
 * month, what a month still under way is compared with) by their days: "Dec 1", "Dec 1–15", or across months with
 * the year ("Nov 20 – Dec 5, 2026").
 */
export function periodName(p: Period): string {
  if (p.kind === "year") return p.from.slice(0, 4);
  if (p.kind !== "custom") return monthName(p.from);
  const day = (d: string) => String(Number(d.slice(8)));
  if (p.from.slice(0, 7) !== p.to.slice(0, 7)) return formatRange(p.from, p.to, null);
  return p.from === p.to ? `${shortMonth(p.from)} ${day(p.from)}` : `${shortMonth(p.from)} ${day(p.from)}–${day(p.to)}`;
}

/**
 * What Insights compares a period with, named: the period before ("November", "2025"), or while the period is under
 * way the same days of it, with their year in a year's comparison ("Dec 1–15"; "Jan 1, 2026", "Jan 1 – Mar 5, 2026").
 */
export const beforeName = (view: { period: Period; previous: Period }): string =>
  view.previous.kind === "custom" && view.period.kind === "year" ? formatRange(view.previous.from, view.previous.to, null) : periodName(view.previous);

/**
 * A bar as long as `cents` is of `most` (the longest line's), drawn by CSS, so no number is worked out here. Nothing
 * for $0.00 or less (a refund bigger than the spend draws no bar; its amount says it).
 */
function Bar({ cents, most, className }: { cents: number; most: number; className: string }) {
  if (cents <= 0 || most <= 0) return <span className="block h-1.5" />;
  return <span className={cn("block h-1.5 min-w-1.5 rounded-full", className)} style={{ width: `calc(100% * ${cents} / ${most})` }} />;
}

/** This period's bar in the category's color, and the period before's thin and quiet under it (Year: this one only). */
export function CompareBars({ line, most, color, withBefore }: { line: InsightsLine; most: number; color: CategoryColor | null; withBefore: boolean }) {
  return (
    <span aria-hidden className="flex flex-col gap-1">
      <Bar cents={line.now} most={most} className={color ? categoryColorClass[color] : "bg-muted-foreground/60"} />
      {withBefore && <Bar cents={line.before} most={most} className="h-1 bg-muted-foreground/25" />}
    </span>
  );
}

/** The key under a comparison: this period's mark, and the one before's (`beforeName`: the same days, while it's under way). */
export function CompareKey({ period, previous, color }: { period: Period; previous: Period; color: CategoryColor | null }) {
  return (
    <span data-testid="compare-key" className="flex items-center gap-3 text-caption text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className={cn("inline-block h-1.5 w-3 rounded-full", color ? categoryColorClass[color] : "bg-foreground")} />
        {periodName(period)}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className="inline-block h-1 w-3 rounded-full bg-muted-foreground/25" />
        {beforeName({ period, previous })}
      </span>
    </span>
  );
}

/**
 * Lines against the period before, one row each (a phone's list, and the category screen's subcategories): its dot
 * and name, the change in words, this period's amount, a chevron, and the two bars. The whole row opens `href`.
 */
export function LineList({
  lines,
  hrefOf,
  compare,
  label,
  testId,
  color,
}: {
  lines: InsightsLine[];
  hrefOf: (line: InsightsLine) => string;
  /** Against the period before ("$112.45 less"), or, in a year, each one's percent of the whole ("61.6%"). */
  compare: boolean;
  label: string;
  testId: string;
  /** One color for every line (a category's subcategories), else each line's own. */
  color?: CategoryColor | null;
}) {
  const most = Math.max(0, ...lines.flatMap((l) => [l.now, compare ? l.before : 0]));
  return (
    <ul aria-label={label} className="flex flex-col divide-y rounded-[18px] border bg-card px-4">
      {lines.map((line) => {
        const aside = compare ? changeWords(line) : line.percent !== null ? percentWords(line.percent) : null;
        return (
          <li key={`${line.key}${line.own ? ":own" : ""}`} data-testid={testId} data-line={line.name}>
            <Link href={hrefOf(line)} className="tap flex min-h-14 flex-col justify-center gap-2 py-3 outline-none focus-visible:bg-accent">
              <span className="flex items-center gap-3">
                {color === undefined && <CategoryDot color={line.color ?? undefined} />}
                <span className="min-w-0 flex-1 truncate">{line.name}</span>
                {aside && (
                  <span data-testid="line-change" className="shrink-0 text-caption text-muted-foreground tabular-nums">
                    {aside}
                  </span>
                )}
                <span data-testid="line-amount"><Money cents={line.now} className="font-medium" /></span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </span>
              <CompareBars line={line} most={most} color={color === undefined ? line.color : color} withBefore={compare} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The chart's twelve months as columns (`InsightsTrend`: a year's, or the twelve up to a month; a single series, no legend), the period's month picked out in ink (or the
 * category's color), and the average as a dashed line, named with its number in the key under the chart (beside the
 * same dash). With a mouse each column is a link the height of the chart, opening its month in Insights; hover or
 * focus shows its amount. The month list under it is the same numbers as text: each month's name opens it (the way
 * in on a touch screen, where a column is too narrow to tap), each amount its payments.
 */
export function MonthBars({
  trend,
  period,
  today,
  category,
  color,
  filters,
}: {
  trend: InsightsTrend;
  period: Period;
  today: string;
  category: string | null;
  color: CategoryColor | null;
  /** What each month's payments are narrowed to (a category), for the list's links. */
  filters: Partial<Filters>;
}) {
  const most = Math.max(0, ...trend.months.map((m) => m.yourSpend ?? 0), trend.average ?? 0);
  const monthWords = (m: { from: string }) => `${shortMonth(m.from)} ${m.from.slice(0, 4)}`;
  const picked = period.kind === "month" ? period.from : null;
  const pickedClass = color ? categoryColorClass[color] : "bg-foreground";
  return (
    <figure className="flex flex-col gap-3">
      <div className="relative">
        {/* The plot: twelve columns, bars grow up from one baseline. With a mouse each column opens its month; on a touch
            screen a twelfth of a phone is too narrow to tap (DESIGN.md's 44px), so there the month list below is the way in. */}
        <ol aria-label={`Your spend each month, ${trendLabel(trend)}`} className="relative grid h-40 grid-cols-12 items-end border-b border-border pointer-coarse:pointer-events-none">
          {trend.months.map((m) => {
            const on = m.from === picked;
            const name = monthWords(m);
            const words = m.yourSpend === null ? `${name}: nothing yet` : `${name}: ${formatCents(m.yourSpend)}`;
            return (
              <li key={m.month} className="group relative flex h-full">
                <Link
                  href={insightsHref({ kind: "month", from: m.from, to: m.to }, today, category)}
                  aria-label={`${words}. Open ${name}`}
                  aria-current={on ? "true" : undefined}
                  data-testid="month-bar"
                  data-month={m.month}
                  className="relative flex h-full w-full items-end justify-center px-[1px] outline-none"
                >
                  {m.yourSpend !== null && m.yourSpend > 0 && most > 0 && (
                    <span
                      className={cn("block w-full max-w-6 rounded-t-[4px] transition-opacity group-hover:opacity-80 group-has-focus-visible:opacity-80", on ? pickedClass : "bg-muted-foreground/25")}
                      style={{ height: `calc(100% * ${m.yourSpend} / ${most})` }}
                    />
                  )}
                  <span aria-hidden className="absolute inset-0 rounded-md ring-ring group-has-focus-visible:ring-[3px]" />
                </Link>
                {/* Its amount on hover and focus, over the column (the list below has every one as text). */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute -top-7 left-1/2 z-10 -translate-x-1/2 rounded-md bg-foreground px-1.5 py-0.5 text-[0.6875rem] font-medium whitespace-nowrap text-background tabular-nums opacity-0 transition-opacity group-hover:opacity-100 group-has-focus-visible:opacity-100"
                >
                  {m.yourSpend === null ? "—" : formatCents(m.yourSpend)}
                </span>
              </li>
            );
          })}
          {trend.average !== null && most > 0 && (
            <li
              aria-hidden
              data-testid="average-line"
              className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-muted-foreground"
              style={{ bottom: `calc(100% * ${trend.average} / ${most})` }}
            />
          )}
          {/* Its name and number are in the key under the chart, beside the same dash: a label on the line would sit on a bar. */}
        </ol>
        <ol aria-hidden className="mt-1.5 grid grid-cols-12 text-center text-[0.6875rem] text-muted-foreground">
          {trend.months.map((m) => (
            <li key={m.month} className={cn(m.from === picked && "font-semibold text-foreground")}>
              {shortMonth(m.from).slice(0, 1)}
            </li>
          ))}
        </ol>
      </div>
      {trend.average !== null && (
        <figcaption className="flex items-center gap-2 text-caption text-muted-foreground">
          <span aria-hidden className="inline-block w-4 border-t-[1.5px] border-dashed border-muted-foreground" />
          <span>
            Average <span data-testid="average"><Money cents={trend.average} className="text-foreground" /></span> a month
            {trend.averageOver < 12 && ` over ${countOf(trend.averageOver, "month")}`}
          </span>
        </figcaption>
      )}
      {/* The chart as text: every month's number, each opening its payments. */}
      <details className="group/table text-caption">
        <summary className="tap inline-flex h-8 cursor-pointer items-center rounded-md text-link marker:content-none">Each month as a list</summary>
        {/* Each month's name opens it here in Insights; its amount opens its payments. Both 44px on a touch screen. */}
        <ul className="mt-1 flex flex-col divide-y">
          {trend.months.map((m) => (
            <li key={m.month} className="flex min-h-11 items-center justify-between gap-3">
              <Link
                href={insightsHref({ kind: "month", from: m.from, to: m.to }, today, category)}
                data-testid="month-open"
                className={cn("tap inline-flex items-center gap-0.5 rounded-md text-link", m.from === picked && "font-semibold text-foreground")}
                aria-current={m.from === picked ? "true" : undefined}
              >
                {monthWords(m)}
                <ChevronRight className="size-3.5" aria-hidden />
              </Link>
              {m.yourSpend === null ? (
                <span className="text-muted-foreground">Nothing yet</span>
              ) : (
                <Link href={activityHref({ kind: "month", from: m.from, to: m.to }, filters)} data-testid="month-amount" className="tap inline-flex items-center gap-1">
                  <Money cents={m.yourSpend} className="font-medium" />
                  <span className="text-muted-foreground">
                    · {countOf(m.payments, "payment")}
                  </span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </details>
    </figure>
  );
}

/** Top places: each one's tile, name, category and how many payments, its your spend, opening exactly those payments. */
export function PlaceList({ places, hrefOf, testId = "place" }: { places: InsightsPlace[]; hrefOf: (place: InsightsPlace) => string; testId?: string }) {
  return (
    <ul aria-label="Top places" className="flex flex-col divide-y rounded-[18px] border bg-card px-4">
      {places.map((p) => (
        <li key={p.key} data-testid={testId} data-place={p.name}>
          <Link href={hrefOf(p)} className="tap flex min-h-15 items-center gap-3 py-2.5 outline-none focus-visible:bg-accent">
            <MerchantTile name={p.name} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{p.name}</span>
              {/* Wraps rather than cutting "115 payments" short on a phone. */}
              <span className="text-caption text-pretty text-muted-foreground">
                {[p.category, countOf(p.payments, "payment")].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span data-testid="place-amount"><Money cents={p.yourSpend} className="font-medium" /></span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
