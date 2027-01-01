"use client";

import { ChevronRight, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ConnectFirst } from "@/components/accounts/connect-first";
import { CategorySheet, paymentsWord } from "@/components/categories/category-sheet";
import { CategoryDot } from "@/components/category-dot";
import { Term } from "@/components/info-tip";
import { HeroMoney, Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";
import { formatCents } from "@/lib/money";
import { activityHref, changeWords, insightsHref, lineFilters, moveWords, percentWords, trendLabel, type InsightsCategory, type InsightsLine, type InsightsView } from "@/lib/tab/insights";
import { periodLabel, shiftPeriod, type Period } from "@/lib/tab/period";
import { categoriesHref, type Filters } from "@/lib/tab/views";
import { useTabView } from "@/lib/tab/store";
import { useThisYear } from "@/lib/tab/today";
import { cn } from "@/lib/utils";

import { beforeName, CompareKey, InsightsPeriodBar, LineList, MonthBars, periodName, PlaceList, SectionHeading } from "./parts";

/**
 * Insights: what a month or a year cost you, against the one before, by category, month by month and by place, and
 * one category opened (its subcategories, its months, its places). Every number is your spend, worked out on the
 * server by the ledger (`lib/server/screens/insights.ts`), and each one opens Activity listing exactly the payments
 * that add up to it. On a phone a category is a screen of its own; on a laptop it opens in the right column.
 */
export function InsightsScreen({ period, today }: { period: Period; today: string }) {
  const thisYear = useThisYear();
  const tab = useTabView();
  const view = tab.insights;
  if (!view) return null;

  if (view.noAccounts) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Insights" />
        <ConnectFirst title="Connect a bank to see where your money goes">
          <p>
            Once your bank, card or Venmo syncs, <Term name="yourSpend" label="your spend" /> shows here by category, month and place.
          </p>
        </ConnectFirst>
      </div>
    );
  }

  const opened = view.category;
  const months = period.kind === "month";
  return (
    <div className={cn("grid gap-x-10 gap-y-7", opened && "lg:grid-cols-[minmax(0,1fr)_24rem]")}>
      {/* On a phone an opened category is its own screen; on a laptop it sits beside the rest. */}
      <div className={cn("min-w-0 flex-col gap-7", opened ? "hidden lg:flex" : "flex")}>
        {/* With a category open, the category's name is the page's one h1. */}
        <PageHeader title="Insights" level={opened ? 2 : 1} />
        <InsightsPeriodBar period={period} today={today} category={opened?.line.key ?? null} />
        {view.beforeTab !== "none" && (
          <p data-testid="before-tab-note" className="rounded-xl bg-secondary px-3 py-2 text-caption text-muted-foreground">
            {view.beforeTab === "all"
              ? `Before ${formatDay(tab.state.startDate, thisYear)}, when Tab starts for you (a week before you connected): as the bank labeled it.`
              : `Some of this is from before ${formatDay(tab.state.startDate, thisYear)}, when Tab starts for you: as the bank labeled it.`}
          </p>
        )}

        <div className={cn("grid gap-7", !opened && "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] xl:items-start xl:gap-x-8")}>
          <Headline view={view} period={period} />

          <section aria-labelledby="by-category" className={cn("flex min-w-0 flex-col gap-3", !opened && "xl:col-start-1 xl:row-start-2")}>
            <SectionHeading
              id="by-category"
              aside={
                <Link href={categoriesHref(insightsHref(period, today))} data-testid="insights-edit-categories" className="tap inline-flex h-8 items-center rounded-md px-2 font-medium text-link">
                  Edit categories
                </Link>
              }
            >
              {months ? "By category" : "Where it went"}
            </SectionHeading>
            {/* Which bar is which (the laptop's table names its columns instead). */}
            <div className="-mt-1 lg:hidden">{months ? <CompareKey period={period} previous={view.previous} color={null} /> : <span className="text-caption text-muted-foreground">% of your spend</span>}</div>
            {view.lines.length === 0 ? (
              <p className="text-muted-foreground">Nothing spent in {periodLabel(period)}.</p>
            ) : (
              <>
                <div className="lg:hidden">
                  <LineList lines={view.lines} hrefOf={(l) => insightsHref(period, today, l.key)} compare={months} label="By category" testId="insights-line" />
                </div>
                <CategoryTable view={view} period={period} today={today} />
              </>
            )}
          </section>

          <section aria-labelledby="month-by-month" className={cn("flex min-w-0 flex-col gap-3 rounded-[18px] border bg-card p-4", !opened && "xl:col-start-2 xl:row-start-1")}>
            <SectionHeading id="month-by-month" aside={trendLabel(view.trend)}>
              Your spend, month by month
            </SectionHeading>
            <MonthBars trend={view.trend} period={period} today={today} category={null} color={null} filters={{}} />
            <AverageWords view={view} period={period} />
          </section>

          {view.places.length > 0 && (
            <section aria-labelledby="top-places" className={cn("flex min-w-0 flex-col gap-3", !opened && "xl:col-start-2 xl:row-start-2")}>
              <SectionHeading id="top-places" aside="your spend">
                Top places · {periodName(period)}
              </SectionHeading>
              <PlaceList places={view.places} hrefOf={(p) => activityHref(period, { place: p.key })} />
            </section>
          )}
        </div>
      </div>

      {opened && (
        <aside aria-label={opened.line.name} className="min-w-0 lg:sticky lg:top-6 lg:self-start lg:rounded-[20px] lg:border lg:bg-card lg:p-5">
          <CategoryView category={opened} view={view} period={period} today={today} />
        </aside>
      )}
    </div>
  );
}

/** Your spend for the period, opening its payments, and how it moved from the period before, in one or two sentences. */
function Headline({ view, period }: { view: InsightsView; period: Period }) {
  const months = period.kind === "month";
  // The category that moved most the way the whole did (only worth saying with more than one).
  const leadLine = view.lead && view.lines.length > 1 ? view.lines.find((l) => l.key === view.lead?.key) : undefined;
  const lead = view.lead && leadLine ? { mostOf: view.lead.mostOf, line: leadLine } : null;
  return (
    <section aria-label="Your spend" className="flex min-w-0 flex-col gap-2">
      <span className="text-body text-muted-foreground">
        <Term name="yourSpend" />
      </span>
      <Link
        href={activityHref(period)}
        data-testid="insights-your-spend"
        aria-label={`Your spend in ${periodLabel(period)}: ${formatCents(view.yourSpend)}. See the ${paymentsWord(view.payments)}`}
        className="w-fit rounded-md text-[4rem] outline-none focus-visible:ring-[3px] focus-visible:ring-ring md:text-[5rem]"
      >
        <HeroMoney cents={view.yourSpend} />
      </Link>
      <p data-testid="insights-change" className="text-pretty">
        {!months && view.trend.average !== null && (
          <>
            About <span className="font-semibold">{formatCents(view.trend.average)} a month</span>.{" "}
          </>
        )}
        <Against line={{ now: view.yourSpend, before: view.before, change: view.change }} view={view} filters={{}} />
        {lead && (
          <>
            {" "}
            {lead.mostOf ? "Most of it" : "The biggest change"}: {lead.line.name}, {moveWords(lead.line.change)}.
          </>
        )}
        {!months && (
          <span className="text-muted-foreground">
            {" "}
            Your shares only: what you <Term name="paidForOthers" label="paid for others" /> isn&apos;t in it.
          </span>
        )}
      </p>
    </section>
  );
}

/**
 * "$718.81 less than November ($4,565.58).", with the period before's number opening its payments. While the period
 * is under way, against the same days of the one before: "So far, $195.77 less than the same days of December (Dec
 * 1–15: $4,300.12)."
 */
export function Against({ line, view, filters }: { line: Pick<InsightsLine, "now" | "before" | "change">; view: Pick<InsightsView, "period" | "previous" | "soFar">; filters: Partial<Filters> }) {
  const { now, before } = line;
  const { previous } = view;
  const name = beforeName(view);
  const link = (
    <Link href={activityHref(previous, filters)} data-testid="insights-before" className="hit rounded-sm underline decoration-border underline-offset-4 hover:decoration-foreground">
      <Money cents={before} />
    </Link>
  );
  const words = changeWords(line);
  if (view.soFar) {
    // The period before, as a whole ("December", "2026"): the days compared are named beside their number. Every
    // sentence says "so far" and "the same days", nothing to compare with included (Jan 1's "Dec 1" alone says neither).
    const whole = periodName(shiftPeriod(view.period, -1));
    if (before === 0 && now === 0) return <>So far, nothing, and nothing in the same days of {whole} either ({name}).</>;
    if (before === 0) return <>So far, nothing in the same days of {whole} to compare with ({name}).</>;
    if (words === "same") return <>So far, the same as the same days of {whole} ({name}: {link}).</>;
    return (
      <>
        So far, <span className="font-semibold">{words}</span> than the same days of {whole} ({name}: {link}).
      </>
    );
  }
  if (before === 0 && now === 0) return <>Nothing in {name} either.</>;
  if (before === 0) return <>Nothing in {name} to compare with.</>;
  if (words === "same") return <>The same as {name} ({link}).</>;
  return (
    <>
      <span className="font-semibold">{words}</span> than {name} ({link}).
    </>
  );
}

/** Under the months: how the month sits against the year's average. */
function AverageWords({ view, period }: { view: InsightsView; period: Period }) {
  const v = view.trend.vsAverage;
  return (
    <p data-testid="average-words" className="text-caption text-muted-foreground">
      {/* A mouse clicks a column; a finger taps a month in the list (the columns are too narrow to tap). Only a fine
          pointer is told to click: a touch screen, or one that says neither, is told to tap. */}
      <span className="hidden pointer-fine:inline">Click a month to open it.</span>
      <span className="pointer-fine:hidden">Tap a month in Each month as a list to open it.</span>
      {period.kind === "month" && v !== null && (
        <>
          {" "}
          {periodName(period)} is {v === 0 ? "right at" : <><span className="text-foreground">{formatCents(Math.abs(v))}</span> {v > 0 ? "over" : "under"}</>} your average.
        </>
      )}
    </p>
  );
}

/**
 * The laptop's comparison: a table, each category's this period and the period before (each amount opening its
 * payments), the change in words, and a chevron: the row opens the category beside it.
 */
function CategoryTable({ view, period, today }: { view: InsightsView; period: Period; today: string }) {
  const months = period.kind === "month";
  // A subcategory's page picks out the category it's under.
  const opened = view.category?.parent?.key ?? view.category?.line.key;
  return (
    <div className="hidden rounded-[18px] border bg-card px-4 py-2 lg:block">
      <table className="w-full text-left" aria-label="By category">
        <thead>
          <tr className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">
            <th scope="col" className="py-2 font-normal">Category</th>
            <th scope="col" className="py-2 text-right font-normal">{periodName(period)}</th>
            {!months && <th scope="col" className="py-2 text-right font-normal">% of spend</th>}
            <th scope="col" className="py-2 text-right font-normal">{beforeName(view)}</th>
            <th scope="col" className="py-2 text-right font-normal">Change</th>
            <th scope="col" className="w-6 py-2"><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody>
          {view.lines.map((line) => {
            const on = line.key === opened;
            return (
              <tr key={line.key} data-testid="insights-row" data-line={line.name} className={cn("relative border-t transition-colors hover:bg-accent/60", on && "bg-accent")}>
                <th scope="row" className="py-0 font-normal">
                  {/* The row opens the category beside the table: this link covers it, under the amounts' own links. */}
                  <Link
                    href={insightsHref(period, today, line.key)}
                    aria-current={on ? "true" : undefined}
                    className="flex h-11 items-center gap-2.5 outline-none after:absolute after:inset-0 focus-visible:underline"
                  >
                    <CategoryDot color={line.color ?? undefined} />
                    <span className="truncate">{line.name}</span>
                  </Link>
                </th>
                <td className="text-right">
                  <Link href={activityHref(period, lineFilters(line))} data-testid="row-now" className="relative z-10 rounded-sm font-medium hover:underline">
                    <Money cents={line.now} />
                  </Link>
                </td>
                {!months && <td className="text-right text-caption text-muted-foreground tabular-nums">{line.percent === null ? "" : percentWords(line.percent)}</td>}
                <td className="text-right">
                  <Link href={activityHref(view.previous, lineFilters(line))} data-testid="row-before" className="relative z-10 rounded-sm text-muted-foreground hover:text-foreground hover:underline">
                    <Money cents={line.before} />
                  </Link>
                </td>
                <td className="text-right text-caption text-muted-foreground tabular-nums">{changeWords(line)}</td>
                <td className="text-right">
                  <ChevronRight className="ml-auto size-4 text-muted-foreground" aria-hidden />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** One category opened: its number against the period before, its year, its subcategories, its places, all its payments, and Rename, Color, Merge and Archive. */
function CategoryView({ category, view, period, today }: { category: InsightsCategory; view: InsightsView; period: Period; today: string }) {
  const tab = useTabView();
  const { line, trend, subs, places, parent } = category;
  const filters = lineFilters(line);
  const months = period.kind === "month";
  // A subcategory goes back to the category it's under; a category to Insights.
  const back = parent ? { href: insightsHref(period, today, parent.key), label: parent.name } : { href: insightsHref(period, today), label: "Insights" };
  // The chart's months as Activity's days (a year, or the twelve months up to this one).
  const trendPeriod: Period = { kind: months ? "custom" : "year", from: trend.from, to: trend.to };
  // The category itself, to change right here (the Categories sheet); none for No category.
  const editable = tab.state.categories.find((c) => c.id === line.key && !c.mergedInto);
  const [editing, setEditing] = useState<"top" | "name" | "more" | null>(null);
  return (
    <div data-testid="insights-category" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href={back.href} className="tap -ml-1.5 inline-flex h-8 w-fit items-center gap-0.5 rounded-md pr-2 text-body text-muted-foreground hover:text-foreground lg:hidden">
          <ChevronRight className="size-4 rotate-180" aria-hidden />
          {back.label}
        </Link>
        {parent && (
          <Link href={back.href} className="hidden h-8 w-fit items-center gap-0.5 rounded-md pr-2 text-caption text-muted-foreground hover:text-foreground lg:inline-flex">
            <ChevronRight className="size-3.5 rotate-180" aria-hidden />
            {parent.name}
          </Link>
        )}
        <div className="flex items-center justify-between gap-3">
          <h1 className="hero flex min-w-0 items-center gap-3 text-[2.25rem] leading-[1.1]">
            <CategoryDot color={line.color ?? undefined} className="size-3" />
            <span className="truncate">{line.name}</span>
          </h1>
          <Button asChild variant="ghost" size="icon" className="hidden lg:inline-flex">
            <Link href={insightsHref(period, today)} aria-label={`Close ${line.name}`}>
              <X className="size-5" aria-hidden />
            </Link>
          </Button>
        </div>
        {/* Change the category right where you look at it: the same sheet as Categories. */}
        {editable && (
          <div role="group" aria-label={`Change ${line.name}`} className="mt-2 flex flex-wrap gap-2">
            {(
              [
                ["Rename", "name"],
                ["Color", "top"],
                ["Merge", "more"],
                ["Archive", "more"],
              ] as const
            ).map(([label, start]) => (
              <Button key={label} type="button" variant="secondary" size="sm" className="tap" data-testid={`category-${label.toLowerCase()}`} onClick={() => setEditing(start)}>
                {label}
              </Button>
            ))}
          </div>
        )}
      </div>
      {editable && <CategorySheet editing={editing ? editable : null} start={editing ?? "top"} counts={tab.categoryUse?.own ?? {}} onClose={() => setEditing(null)} />}

      {/* On a phone the period moves here too (‹ December 2026 ›), keeping the category open. */}
      <div className="lg:hidden">
        <InsightsPeriodBar period={period} today={today} category={line.key} />
      </div>

      <section aria-label={`${line.name}: your spend`} className="flex flex-col gap-2">
        <span className="text-caption text-muted-foreground">
          {periodLabel(period)} · <Term name="yourSpend" label="your spend" />
        </span>
        <Link
          href={activityHref(period, filters)}
          data-testid="category-your-spend"
          aria-label={`${line.name} in ${periodLabel(period)}: ${formatCents(line.now)}. See the ${paymentsWord(line.payments)}`}
          className="w-fit rounded-md text-[3.25rem] outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <HeroMoney cents={line.now} />
        </Link>
        <p className="text-pretty">
          <Against line={line} view={view} filters={filters} />
          {months && (
            <>
              {" "}
              {trendLabel(trend)}:{" "}
              <Link href={activityHref(trendPeriod, filters)} data-testid="category-year" className="hit rounded-sm underline decoration-border underline-offset-4 hover:decoration-foreground">
                <Money cents={trend.total} />
              </Link>
              {trend.average !== null && <>, about {formatCents(trend.average)} a month</>}.
            </>
          )}
        </p>
      </section>

      <section aria-label={`${line.name}, month by month`} className="rounded-[18px] border bg-card p-4 lg:border-0 lg:bg-transparent lg:p-0">
        <MonthBars trend={trend} period={period} today={today} category={line.key} color={line.color} filters={filters} />
      </section>

      {subs.length > 0 && (
        <section aria-labelledby="subcategories" className="flex flex-col gap-3">
          <SectionHeading id="subcategories" aside={months ? <CompareKey period={period} previous={view.previous} color={line.color} /> : `% of ${line.name}`}>
            In {line.name}
          </SectionHeading>
          {/* Each subcategory opens its own page; Other (its own payments, not in one) opens those payments. */}
          <LineList
            lines={subs}
            hrefOf={(s: InsightsLine) => (s.own ? activityHref(period, lineFilters(s)) : insightsHref(period, today, s.key))}
            compare={months}
            label={`In ${line.name}`}
            testId="insights-sub"
            color={line.color}
          />
        </section>
      )}

      {places.length > 0 && (
        <section aria-labelledby="category-places" className="flex flex-col gap-3">
          <SectionHeading id="category-places" aside="your spend">
            Top places · {periodName(period)}
          </SectionHeading>
          <PlaceList places={places} hrefOf={(p) => activityHref(period, { ...filters, place: p.key })} testId="category-place" />
        </section>
      )}

      <Button asChild size="lg" className="w-full">
        <Link href={activityHref(period, filters)} data-testid="category-see-all">
          See all {paymentsWord(line.payments)} · <Money cents={line.now} />
        </Link>
      </Button>
    </div>
  );
}
