"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { RowItem } from "@/components/activity/row-item";
import { categoryColorClass, CategoryDot } from "@/components/category-dot";
import { InfoTip, Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { inputClass } from "@/components/sheet";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { homeView, periodFilters, type HomeGroup } from "@/lib/tab/home";
import {
  periodHref,
  periodKinds,
  periodLabel,
  shiftPeriod,
  switchPeriod,
  type Period,
  type PeriodKind,
} from "@/lib/tab/period";
import { useTabView } from "@/lib/tab/store";
import { filtersToQuery, formatDay } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

const unitOf: Record<PeriodKind, string> = { month: "month", quarter: "quarter", year: "year", custom: "range" };

/**
 * Home: what a period really cost you, where it went, and what's waiting.
 * Every number is the ledger's (lib/tab/home.ts), and each one opens what's
 * behind it: Activity filtered to the period (and category), To review,
 * "$X left", or People.
 */
export function HomeScreen({ period, today }: { period: Period; today: string }) {
  const tab = useTabView();
  const home = homeView(tab, period);
  const label = periodLabel(period);
  const activity = (more?: Parameters<typeof periodFilters>[1]) => `/activity${filtersToQuery(periodFilters(period, more))}`;

  if (home.noAccounts) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-heading font-semibold tracking-tight">Home</h1>
        <EmptyState
          title="Connect a bank to see your month"
          action={
            <Button asChild>
              <Link href="/accounts">Connect a bank</Link>
            </Button>
          }
        >
          <p>
            Once your bank, card or Venmo syncs, <Term name="yourSpend" label="your spend" />,{" "}
            <Term name="totalPaid" label="total paid" /> and <Term name="owedToYou" label="owed to you" /> show here.
          </p>
        </EmptyState>
      </div>
    );
  }

  const { totals } = home;
  const spent = home.groups.length > 0 || home.other !== 0;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="sr-only">Home</h1>
      <PeriodBar period={period} today={today} label={label} />

      {home.beforeTab !== "none" && (
        <p data-testid="before-tab-note" className="rounded-lg bg-secondary px-3 py-2 text-caption text-muted-foreground">
          {home.beforeTab === "all"
            ? `Before you connected on ${formatDay(tab.state.startDate)}: as the bank labeled it. You can still open and change any row.`
            : `Some of this is from before you connected on ${formatDay(tab.state.startDate)}, as is: as the bank labeled it.`}
        </p>
      )}

      <section aria-label="Your numbers" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-caption text-muted-foreground">
            <Term name="yourSpend" />
          </span>
          <Link
            href={activity()}
            data-testid="your-spend"
            className="w-fit rounded-md text-display font-semibold tracking-tight outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            <Money cents={totals.yourSpend} wholeDollars />
          </Link>
          {totals.pending.yourSpend !== 0 && (
            <span data-testid="pending" className="text-caption text-muted-foreground">
              Includes <Money cents={totals.pending.yourSpend} wholeDollars /> <Term name="pending" label="pending" />
            </span>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-3">
          <Stat term="totalPaid" href={activity()} cents={totals.totalPaid} testId="total-paid" />
          <Stat term="paidForOthers" href={activity()} cents={totals.paidForOthers} testId="paid-for-others" />
        </dl>
      </section>

      <section aria-labelledby="by-category" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <h2 id="by-category" className="text-caption font-medium text-muted-foreground">
          By category
        </h2>
        {spent ? (
          <>
            <CategoryBar groups={home.groups} other={home.other} />
            <ul className="-mx-2 grid gap-x-4 sm:grid-cols-2">
              {home.groups.map((g) => {
                const name = g.category?.name ?? "No category";
                const body = (
                  <>
                    <CategoryDot color={g.category?.color} />
                    <span className="flex-1 truncate">{name}</span>
                    <Money cents={g.yourSpend} wholeDollars className="text-muted-foreground" />
                  </>
                );
                return (
                  <li key={g.categoryId} data-testid="category" data-category={name}>
                    {g.category ? (
                      <Link
                        href={activity({ category: g.categoryId })}
                        className="tap flex h-10 items-center gap-2 rounded-lg px-2 transition-colors hover:bg-accent"
                      >
                        {body}
                        <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
                      </Link>
                    ) : (
                      <span className="tap flex h-10 items-center gap-2 px-2 pr-7.5">{body}</span>
                    )}
                  </li>
                );
              })}
              {home.other !== 0 && (
                <li data-testid="category" data-category="Other" className="tap flex h-10 items-center gap-2 px-2 pr-7.5">
                  <span aria-hidden className="inline-block size-2 shrink-0 rounded-full bg-muted-foreground/30" />
                  <span className="flex-1 truncate">Other</span>
                  <Money cents={home.other} wholeDollars className="text-muted-foreground" />
                </li>
              )}
            </ul>
          </>
        ) : (
          <p className="text-muted-foreground">Nothing spent in {label}.</p>
        )}
      </section>

      <div className={cn("grid gap-3", home.moneyLeft.payments > 0 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2")}>
        <Tile href="/activity?view=review" testId="to-review" label={<Term name="toReview" />}>
          <span className={cn("tabular-nums", home.toReview > 0 && "text-attention")}>{home.toReview}</span>
        </Tile>
        <Tile
          href="/people"
          testId="owed-to-you"
          label={
            <span className="inline-flex items-baseline gap-1">
              Owed to you · today
              <InfoTip name="owedToYou" />
            </span>
          }
        >
          <Money cents={home.owedToYou} wholeDollars />
        </Tile>
        {home.moneyLeft.payments > 0 && (
          <Tile
            href="/activity?view=left"
            testId="money-left"
            label={<Term name="xLeft" label="Left to link" />}
            className="col-span-2 sm:col-span-1"
          >
            <Money cents={home.moneyLeft.cents} wholeDollars />
            <span className="block text-caption font-normal text-muted-foreground" data-testid="money-left-payments">
              on {home.moneyLeft.payments} {home.moneyLeft.payments === 1 ? "payment" : "payments"}
            </span>
          </Tile>
        )}
      </div>

      <section aria-labelledby="recent" className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <h2 id="recent" className="text-caption font-medium text-muted-foreground">
            Recent
          </h2>
          <Link href={activity()} className="tap inline-flex h-8 items-center rounded-md px-2 text-caption font-medium text-primary">
            See all
          </Link>
        </div>
        {home.recent.length > 0 ? (
          <ul aria-label="Recent rows" className="divide-y overflow-hidden rounded-xl border bg-card">
            {home.recent.map((view) => (
              <RowItem
                key={view.row.id}
                view={view}
                href={`/activity/${encodeURIComponent(view.row.id)}`}
                reviewing={false}
                selected={false}
                onLooksRight={() => {}}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-muted-foreground">No rows in {label}.</p>
        )}
      </section>
    </div>
  );
}

/** ‹ December 2026 ›, and Month · Quarter · Year · Custom. Custom picks its days with a plain form. */
function PeriodBar({ period, today, label }: { period: Period; today: string; label: string }) {
  const unit = unitOf[period.kind];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="-ml-2 flex items-center gap-1">
          <Button asChild variant="ghost" size="icon">
            <Link href={periodHref(shiftPeriod(period, -1), today)} aria-label={`Previous ${unit}`}>
              <ChevronLeft className="size-5" aria-hidden />
            </Link>
          </Button>
          <h2 data-testid="period" className="min-w-0 text-title font-semibold tabular-nums">
            {label}
          </h2>
          <Button asChild variant="ghost" size="icon">
            <Link href={periodHref(shiftPeriod(period, 1), today)} aria-label={`Next ${unit}`}>
              <ChevronRight className="size-5" aria-hidden />
            </Link>
          </Button>
        </div>
        <nav aria-label="Period" className="flex rounded-lg bg-secondary p-0.5">
          {periodKinds.map((k) => {
            const on = period.kind === k.value;
            return (
              <Link
                key={k.value}
                href={periodHref(switchPeriod(period, k.value), today)}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "tap flex h-9 items-center rounded-md px-3 text-caption font-medium transition-colors",
                  on ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {k.label}
              </Link>
            );
          })}
        </nav>
      </div>
      {period.kind === "custom" && (
        <form action="/" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="p" value="custom" />
          <label className="flex flex-1 flex-col gap-1 text-caption text-muted-foreground">
            From
            <input type="date" name="from" defaultValue={period.from} required className={cn(inputClass, "text-foreground")} />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-caption text-muted-foreground">
            To
            <input type="date" name="to" defaultValue={period.to} required className={cn(inputClass, "text-foreground")} />
          </label>
          <Button type="submit" variant="outline">
            Show
          </Button>
        </form>
      )}
    </div>
  );
}

function Stat({ term, href, cents, testId }: { term: "totalPaid" | "paidForOthers"; href: string; cents: number; testId: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl bg-secondary/60 px-3 py-2.5">
      <dt className="text-caption text-muted-foreground">
        <Term name={term} />
      </dt>
      <dd>
        <Link href={href} data-testid={testId} className="hit rounded-md text-title font-semibold">
          <Money cents={cents} wholeDollars />
        </Link>
      </dd>
    </div>
  );
}

/** Your spend by category as one bar: each slice's width is its share of the bar, by cents (flex-grow, no math). */
function CategoryBar({ groups, other }: { groups: HomeGroup[]; other: number }) {
  return (
    <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-secondary">
      {groups.map((g) => (
        <span
          key={g.categoryId}
          className={cn("h-full min-w-1", g.category ? categoryColorClass[g.category.color] : "bg-muted-foreground/50")}
          style={{ flexGrow: g.yourSpend }}
        />
      ))}
      {other > 0 && <span className="h-full min-w-1 bg-muted-foreground/30" style={{ flexGrow: other }} />}
    </div>
  );
}

function Tile({
  href,
  label,
  testId,
  className,
  children,
}: {
  href: string;
  label: React.ReactNode;
  testId: string;
  className?: string;
  children: React.ReactNode;
}) {
  // The ⓘ in the label is a button of its own, so the label sits beside the link, not inside it.
  return (
    <div className={cn("relative flex flex-col gap-1 rounded-xl border bg-card p-4 transition-colors has-[a:hover]:bg-accent", className)}>
      <span className="relative z-10 w-fit text-caption text-muted-foreground">{label}</span>
      <Link href={href} data-testid={testId} className="text-heading font-semibold after:absolute after:inset-0 after:content-['']">
        {children}
      </Link>
    </div>
  );
}
