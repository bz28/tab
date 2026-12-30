"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { RowItem } from "@/components/activity/row-item";
import { categoryColorClass, CategoryDot } from "@/components/category-dot";
import { InfoTip, Term } from "@/components/info-tip";
import { Avatar, MerchantTile } from "@/components/avatar";
import { HeroMoney, Money } from "@/components/money";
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
import { peopleList } from "@/lib/labels/sheets";
import { formatCents } from "@/lib/money";
import { filterRows, filtersToQuery, noFilters, startWords } from "@/lib/tab/views";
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
  // Who owes you today, most first: the Owed to you card's faces (each opens their card).
  const owing = peopleList(tab.state)
    .people.filter((p) => p.owesYou > 0)
    .sort((a, b) => b.owesYou - a.owesYou);
  const waiting = filterRows(tab, { ...noFilters, view: "review" }).slice(0, 3);

  return (
    <div className="grid gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <h1 className="sr-only">Home</h1>
      <div className="flex min-w-0 flex-col gap-7">
        <PeriodBar period={period} today={today} label={label} />

        {home.beforeTab !== "none" && (
          <p data-testid="before-tab-note" className="rounded-xl bg-secondary px-3 py-2 text-caption text-muted-foreground">
            {home.beforeTab === "all"
              ? `Before ${startWords(tab.state.startDate)}, when Tab starts for you (a week before you connected): as the bank labeled it. You can still open and change any row.`
              : `Some of this is from before ${startWords(tab.state.startDate)}, when Tab starts for you, as is: as the bank labeled it.`}
          </p>
        )}

        <section aria-label="Your numbers" className="flex flex-col gap-2">
          <span className="text-caption text-muted-foreground">
            <Term name="yourSpend" />
          </span>
          <Link
            href={activity()}
            data-testid="your-spend"
            className="w-fit rounded-md text-[4.5rem] outline-none focus-visible:ring-[3px] focus-visible:ring-ring md:text-[5.5rem]"
          >
            <HeroMoney cents={totals.yourSpend} />
          </Link>
          {/* One quiet line: what left your accounts, and how much of it was for friends. */}
          <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-caption text-muted-foreground">
            <Link href={activity()} data-testid="total-paid" className="hit font-medium text-foreground">
              <Money cents={totals.totalPaid} wholeDollars />
            </Link>
            <Term name="totalPaid" label="total paid" />
            <span aria-hidden>·</span>
            <Link href={activity()} data-testid="paid-for-others" className="hit font-medium text-foreground">
              <Money cents={totals.paidForOthers} wholeDollars />
            </Link>
            <Term name="paidForOthers" label="paid for others" />
          </p>
          {totals.pending.yourSpend !== 0 && (
            <span data-testid="pending" className="text-caption text-muted-foreground">
              Includes <Money cents={totals.pending.yourSpend} wholeDollars /> <Term name="pending" label="pending" />
            </span>
          )}
        </section>

        <section aria-labelledby="by-category" className="flex flex-col gap-3">
          <h2 id="by-category" className="sr-only">
            By category
          </h2>
          {spent ? (
            <>
              <CategoryBar groups={home.groups} other={home.other} />
              <ul className="-mx-1.5 flex flex-wrap gap-x-1 lg:mx-0 lg:grid lg:grid-cols-2 lg:gap-x-8">
                {home.groups.map((g) => {
                  const name = g.category?.name ?? "No category";
                  const body = (
                    <>
                      <CategoryDot color={g.category?.color} />
                      <span className="truncate lg:flex-1">{name}</span>
                      <Money cents={g.yourSpend} wholeDollars className="text-muted-foreground lg:font-medium lg:text-foreground" />
                    </>
                  );
                  return (
                    <li key={g.categoryId} data-testid="category" data-category={name} className="min-w-0">
                      {g.category ? (
                        <Link href={activity({ category: g.categoryId })} className={keyItem}>
                          {body}
                          <ChevronRight className="hidden size-3.5 text-muted-foreground lg:block" aria-hidden />
                        </Link>
                      ) : (
                        <span className={cn(keyItem, "lg:pr-7.5")}>{body}</span>
                      )}
                    </li>
                  );
                })}
                {home.other !== 0 && (
                  <li data-testid="category" data-category="Other" className="min-w-0">
                    <span className={cn(keyItem, "lg:pr-7.5")}>
                      <span aria-hidden className="inline-block size-2 shrink-0 rounded-full bg-cat-gray/60" />
                      <span className="truncate lg:flex-1">Other</span>
                      <Money cents={home.other} wholeDollars className="text-muted-foreground lg:font-medium lg:text-foreground" />
                    </span>
                  </li>
                )}
              </ul>
            </>
          ) : (
            <p className="text-muted-foreground">Nothing spent in {label}.</p>
          )}
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <section aria-labelledby="owed" className="flex flex-col gap-3 rounded-[18px] border bg-card p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="owed" className="inline-flex items-baseline gap-1 font-semibold">
              Owed to you
              <InfoTip name="owedToYou" />
            </h2>
            <Link href="/people" data-testid="owed-to-you" className="hit hero text-[1.75rem] leading-none" aria-label={`Owed to you today: ${formatCents(home.owedToYou)}. See People`}>
              <Money cents={home.owedToYou} wholeDollars />
            </Link>
          </div>
          {owing.length === 0 ? (
            <p className="text-caption text-muted-foreground">No one owes you anything today.</p>
          ) : (
            <ul aria-label="Who owes you" className="-mx-1 flex gap-1 overflow-x-auto lg:mx-0 lg:flex-col lg:gap-0">
              {owing.map((p) => (
                <li key={p.person} className="shrink-0">
                  <Link
                    href={`/people/${encodeURIComponent(p.person)}`}
                    className="flex w-18 flex-col items-center gap-1 rounded-xl py-1 transition-colors hover:bg-accent lg:w-full lg:flex-row lg:gap-3 lg:px-1 lg:py-2"
                  >
                    <Avatar name={p.name} />
                    <span className="max-w-full truncate text-[0.75rem] font-semibold lg:flex-1 lg:text-body lg:font-normal">{p.name}</span>
                    <Money cents={p.owesYou} wholeDollars className="text-[0.75rem] font-medium text-muted-foreground lg:text-body lg:text-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Waiting for you" className="flex flex-col lg:rounded-[18px] lg:border lg:bg-card lg:p-4">
          <Link href="/activity?view=review" className="flex min-h-12 items-center gap-3 border-b transition-colors hover:text-foreground lg:border-0">
            <span className="flex-1 lg:font-semibold">
              <Term name="toReview" />
            </span>
            <span
              data-testid="to-review"
              className={cn(
                "rounded-full px-2 py-0.5 text-caption tabular-nums",
                home.toReview > 0 ? "bg-attention-soft text-attention" : "bg-secondary text-muted-foreground",
              )}
            >
              {home.toReview}
            </span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </Link>
          {waiting.length > 0 && (
            <ul aria-label="Waiting rows" className="hidden flex-col lg:flex">
              {waiting.map((view) => (
                <li key={view.row.id}>
                  <Link
                    href={`/activity/${encodeURIComponent(view.row.id)}`}
                    className="flex items-center gap-3 border-b py-2.5 transition-colors hover:bg-accent"
                  >
                    <MerchantTile name={view.row.name} logoUrl={view.row.logoUrl} size="sm" />
                    <span className="min-w-0 flex-1 truncate">{view.row.name}</span>
                    <Money cents={view.row.amount} currency={view.row.currency} signed colorIn className="font-medium" />
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/activity?view=review" className="press inline-flex min-h-11 items-center font-semibold">
                  Review all ›
                </Link>
              </li>
            </ul>
          )}
          {home.moneyLeft.payments > 0 && (
            <Link
              href="/activity?view=left"
              data-testid="money-left"
              className="flex min-h-12 items-center gap-3 transition-colors lg:mt-1 lg:border-t"
            >
              <span className="flex-1 lg:font-semibold">
                <Term name="xLeft" label="Left to link" />
              </span>
              <span className="font-medium tabular-nums">
                <Money cents={home.moneyLeft.cents} wholeDollars />
                <span className="text-muted-foreground" data-testid="money-left-payments">
                  {" "}
                  · {home.moneyLeft.payments} {home.moneyLeft.payments === 1 ? "payment" : "payments"}
                </span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          )}
        </section>
      </div>

      <section aria-labelledby="recent" className="flex min-w-0 flex-col gap-1 lg:col-start-1">
        <div className="flex items-center justify-between">
          <h2 id="recent" className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">
            Recent
          </h2>
          <Link href={activity()} className="tap inline-flex h-8 items-center rounded-md px-2 text-caption font-medium text-link">
            See all
          </Link>
        </div>
        {home.recent.length > 0 ? (
          <ul aria-label="Recent rows" className="divide-y">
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

/** A key entry under the bar: inline on a phone, a line with a chevron on a laptop. */
const keyItem = "tap flex items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-caption transition-colors hover:bg-accent lg:h-11 lg:gap-3 lg:border-b lg:rounded-none lg:px-0 lg:text-body lg:hover:bg-transparent";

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
        <nav aria-label="Period" className="flex rounded-xl bg-secondary p-[3px]">
          {periodKinds.map((k) => {
            const on = period.kind === k.value;
            return (
              <Link
                key={k.value}
                href={periodHref(switchPeriod(period, k.value), today)}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "tap flex h-9 items-center rounded-[9px] px-3 text-caption transition-colors",
                  on ? "bg-card font-semibold text-foreground shadow-xs" : "font-medium text-muted-foreground hover:text-foreground",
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

/** Your spend by category as one bar: each slice's width is its share of the bar, by cents (flex-grow, no math). */
function CategoryBar({ groups, other }: { groups: HomeGroup[]; other: number }) {
  return (
    <div aria-hidden className="flex h-2 gap-0.5 overflow-hidden rounded-[4px] bg-secondary">
      {groups.map((g) => (
        <span
          key={g.categoryId}
          className={cn("h-full min-w-1", g.category ? categoryColorClass[g.category.color] : "bg-cat-gray")}
          style={{ flexGrow: g.yourSpend }}
        />
      ))}
      {other > 0 && <span className="h-full min-w-1 bg-cat-gray/60" style={{ flexGrow: other }} />}
    </div>
  );
}
