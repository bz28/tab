"use client";

import { UNCATEGORIZED } from "@tab/ledger";
import { ChevronLeft, ChevronRight, Settings } from "lucide-react";
import Link from "next/link";

import { AddRowButton } from "@/components/activity/added-row-sheet";
import { ConnectFirst } from "@/components/accounts/connect-first";
import { RowItem } from "@/components/activity/row-item";
import { categoryColorClass, CategoryDot } from "@/components/category-dot";
import { Term } from "@/components/info-tip";
import { Avatar } from "@/components/avatar";
import { ReviewBar } from "@/components/home/review-bar";
import { VenmoNudge } from "@/components/home/venmo-nudge";
import { HeroMoney, Money } from "@/components/money";
import { inputClass } from "@/components/sheet";
import { Button } from "@/components/ui/button";
import { periodFilters, type HomeGroup } from "@/lib/tab/home";
import { insightsHref } from "@/lib/tab/insights";
import {
  periodHref,
  periodKinds,
  periodLabel,
  periodTitle,
  shiftPeriod,
  switchPeriod,
  type Period,
  type PeriodKind,
} from "@/lib/tab/period";
import { useTabView } from "@/lib/tab/store";
import { formatCents } from "@/lib/money";
import { categoriesHref, filtersToQuery, NO_CATEGORY } from "@/lib/tab/views";
import { formatDay } from "@/lib/dates";
import { useThisYear } from "@/lib/tab/today";
import { REQUEST_NOTE, venmoRequestUrl } from "@/lib/venmo";
import { cn } from "@/lib/utils";
import { countOf } from "@/lib/counts";

const unitOf: Record<PeriodKind, string> = { week: "week", month: "month", quarter: "quarter", year: "year", custom: "range" };

/**
 * Home: what a period really cost you, where it went, and what's waiting.
 * Every number is the ledger's (lib/tab/home.ts), and each one opens what's
 * behind it: Activity listing exactly the rows that number adds up (`counts`,
 * from the ledger's one per-row definition), To review, "$X left", or People.
 */
export function HomeScreen({ period, today }: { period: Period; today: string }) {
  const thisYear = useThisYear();
  const tab = useTabView();
  // Worked out on the server for this period, from your whole history (`lib/server/screens/home.ts`).
  const home = tab.home;
  if (!home) return null;
  const label = periodLabel(period);
  const activity = (more?: Parameters<typeof periodFilters>[1]) => `/activity${filtersToQuery(periodFilters(period, more))}`;

  if (home.noAccounts) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-heading font-semibold tracking-tight">Home</h1>
          <SettingsGear />
        </div>
        <ConnectFirst title="Connect a bank to see your month">
          <p>
            Once your bank, card or Venmo syncs, <Term name="yourSpend" label="your spend" />,{" "}
            <Term name="totalPaid" label="total paid" /> and <Term name="owedToYou" label="owed to you" /> show here.
          </p>
        </ConnectFirst>
      </div>
    );
  }

  const { totals } = home;
  const spent = home.groups.length > 0 || home.other !== 0;

  return (
    <div className="grid gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <h1 className="sr-only">Home</h1>
      <div className="flex min-w-0 flex-col gap-7">
        {/* The gear sits on the month's own line, top right, where a phone's settings are looked for. */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <PeriodBar period={period} today={today} />
          </div>
          <SettingsGear />
        </div>

        {home.beforeTab !== "none" && (
          <p data-testid="before-tab-note" className="rounded-xl bg-secondary px-3 py-2 text-caption text-muted-foreground">
            {home.beforeTab === "all"
              ? `Before ${formatDay(tab.state.startDate, thisYear)}, when Tab starts for you (a week before you connected): as the bank labeled it. You can still open and change any row.`
              : `Some of this is from before ${formatDay(tab.state.startDate, thisYear)}, when Tab starts for you, as is: as the bank labeled it.`}
          </p>
        )}

        <section aria-label="Your numbers" className="flex flex-col gap-2">
          <span className="text-body text-muted-foreground">
            <Term name="yourSpend" />
          </span>
          <Link
            href={activity({ counts: "yourSpend" })}
            aria-label={`Your spend: ${formatCents(totals.yourSpend)}. See what adds up to it`}
            data-testid="your-spend"
            className="w-fit rounded-md text-[4.5rem] outline-none focus-visible:ring-[3px] focus-visible:ring-ring md:text-[5.5rem]"
          >
            <HeroMoney cents={totals.yourSpend} />
          </Link>
          {/* One quiet sentence: what left your accounts, how much was for friends, and what's still pending. */}
          <p className="text-caption leading-relaxed text-pretty text-muted-foreground">
            <Link href={activity({ counts: "totalPaid" })} data-testid="total-paid" className="hit text-foreground">
              <Money cents={totals.totalPaid} />
            </Link>{" "}
            <Term name="totalPaid" label="total paid" />,{" "}
            <Link href={activity({ counts: "paidForOthers" })} data-testid="paid-for-others" className="hit text-foreground">
              <Money cents={totals.paidForOthers} />
            </Link>{" "}
            <Term name="paidForOthers" label="paid for others" />
            {totals.pending.yourSpend !== 0 && (
              <span data-testid="pending">
                ,{" "}
                <Link href={activity({ counts: "pending" })} data-testid="pending-link" className="hit text-foreground">
                  <Money cents={totals.pending.yourSpend} />
                </Link>{" "}
                <Term name="pending" label="pending" />
              </span>
            )}
          </p>
        </section>

        <ReviewBar />

        <section aria-labelledby="by-category" className="flex flex-col gap-3">
          <div className="-mb-2 flex items-center justify-between">
            <h2 id="by-category" className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">
              {/* A preview: Insights compares it with the period before, month by month and by place. */}
              <Link href={insightsHref(period.kind === "year" ? period : switchPeriod(period, "month", today), today)} data-testid="home-insights" className="tap -ml-1 inline-flex h-8 items-center gap-0.5 rounded-md px-1 hover:text-foreground">
                By category
                <ChevronRight className="size-3.5" aria-hidden />
              </Link>
            </h2>
            <Link href={categoriesHref("/")} className="tap inline-flex h-8 items-center rounded-md px-2 text-caption font-medium text-link">
              Edit categories
            </Link>
          </div>
          {spent ? (
            <>
              <CategoryBar groups={home.groups} other={home.other} />
              <ul className="flex flex-col lg:grid lg:grid-cols-2 lg:gap-x-8">
                {home.groups.map((g) => {
                  const name = g.category?.name ?? "No category";
                  const body = (
                    <>
                      <CategoryDot color={g.category?.color} />
                      <span className="min-w-0 flex-1 truncate">{name}</span>
                      <Money cents={g.yourSpend} />
                      <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
                    </>
                  );
                  return (
                    <li key={g.categoryId} data-testid="category" data-category={name} className="min-w-0">
                      <Link
                        href={activity({ counts: "yourSpend", category: g.categoryId === UNCATEGORIZED ? NO_CATEGORY : g.categoryId })}
                        className={keyItem}
                      >
                        {body}
                      </Link>
                    </li>
                  );
                })}
                {home.other !== 0 && (
                  <li data-testid="category" data-category="Other" className="min-w-0">
                    <Link href={activity({ counts: "yourSpend", groups: home.otherGroups })} className={keyItem}>
                      <span aria-hidden className="inline-block size-2 shrink-0 rounded-full bg-cat-gray/60" />
                      <span className="min-w-0 flex-1 truncate">Other</span>
                      <Money cents={home.other} />
                      <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                )}
              </ul>
              {home.needCategory.payments > 0 && home.needCategory.cents !== 0 && (
                // To sort: No category's payments that are yours to sort (not the ones from before Tab), Activity's To sort.
                // Two 44px targets, one above the other, neither covering the other: the ⓘ on a row of its own (its tap area
                // fits the row), then the count and Sort → as one link, over the few pixels the ⓘ's area reaches past it.
                <div data-testid="need-category" className="flex flex-col rounded-[14px] bg-attention-soft px-3.5 pb-1">
                  <span className="flex h-11 items-center">
                    <Term name="toSort" className="w-fit font-semibold" />
                  </span>
                  <Link href={activity({ view: "sort" })} data-testid="need-category-link" className="press relative z-10 flex min-h-11 items-center gap-3 transition-colors">
                    <span className="min-w-0 flex-1">
                      {countOf(home.needCategory.payments, "payment")} (<Money cents={home.needCategory.cents} />) with no category yet
                    </span>
                    <span className="text-caption font-semibold">Sort →</span>
                  </Link>
                </div>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">Nothing spent in {label}.</p>
          )}
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <section aria-labelledby="owed" className="flex flex-col gap-3 rounded-[20px] border bg-card p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="owed" className="text-title font-semibold">
              <Term name="owedToYou" label="Owed to you" />
            </h2>
            <Link
              href="/people"
              data-testid="owed-to-you"
              className="hit hero text-[2.375rem] leading-none"
              aria-label={`Owed to you today: ${formatCents(home.owedToYou)}. See People`}
            >
              <HeroMoney cents={home.owedToYou} />
            </Link>
          </div>
          {home.owing.length === 0 ? (
            <p className="text-caption text-muted-foreground">No one owes you anything today.</p>
          ) : (
            <>
              <ul aria-label="Who owes you" className="flex flex-col divide-y border-t">
                {home.owing.map((p) => {
                  if (p.owes < 0) {
                    // Money you owe them: listed, so the list adds up to Owed to you, but nothing to remind them of.
                    const first = p.name.split(" ")[0] ?? p.name;
                    return (
                      <li key={p.person} data-testid="owed-row" className="flex items-center gap-3 py-3">
                        <Link href={`/people/${encodeURIComponent(p.person)}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl">
                          <Avatar name={p.name} size="md" />
                          <span className="flex min-w-0 flex-col gap-0.5">
                            <span className="truncate font-semibold">{p.name}</span>
                            <span className="text-caption text-muted-foreground">You owe {first}</span>
                          </span>
                        </Link>
                        <Money cents={-p.owes} className="shrink-0 font-semibold" />
                      </li>
                    );
                  }
                  const remind = venmoRequestUrl(p.venmoHandle, p.owes, REQUEST_NOTE);
                  return (
                    <li key={p.person} data-testid="owed-row" className="flex items-center gap-3 py-3">
                      <Link href={`/people/${encodeURIComponent(p.person)}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl">
                        <Avatar name={p.name} size="md" />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="font-semibold break-words">{p.name}</span>
                          <span className="text-caption text-muted-foreground">{p.what}</span>
                        </span>
                      </Link>
                      <span className="flex shrink-0 flex-col items-end gap-1.5">
                        <Money cents={p.owes} className="font-semibold text-attention" />
                        {/* Remind for everyone whose Venmo username you saved; the rest share one line under the list. */}
                        {remind && (
                          <Button asChild variant="outline" size="sm" className="h-8 px-3.5 text-[0.75rem]">
                            <a href={remind} target="_blank" rel="noopener noreferrer" aria-label={`Remind ${p.name}: request ${formatCents(p.owes)} on Venmo`}>
                              Remind
                            </a>
                          </Button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <VenmoNudge owing={home.owing} />
              {home.oldest && (
                <p data-testid="owed-oldest" className="text-caption text-muted-foreground">
                  Oldest: {home.oldest.what}, {formatDay(home.oldest.date, thisYear, { weekday: true })} ·{" "}
                  {home.oldest.daysAgo <= 0 ? "today" : `${countOf(home.oldest.daysAgo, "day")} ago`}
                </p>
              )}
            </>
          )}
        </section>

        {home.moneyLeft.payments > 0 && (
          <section aria-label="Waiting for you" className="flex flex-col lg:rounded-[18px] lg:border lg:bg-card lg:px-4 lg:py-1">
            <Link href="/activity?view=left" data-testid="money-left" className="flex min-h-12 items-center gap-3 transition-colors">
              <span className="flex-1 lg:font-semibold">Not linked yet</span>
              <span className="tabular-nums">
                <Money cents={home.moneyLeft.cents} />
                <span data-testid="money-left-payments">
                  {" "}
                  · {countOf(home.moneyLeft.payments, "payment")}
                </span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </section>
        )}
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
                selected={false}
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

/** A category under the bar: a line with its amount in a column and a chevron. */
const keyItem = "tap flex h-11 items-center gap-3 transition-colors hover:text-foreground lg:border-b";

/** ‹ December 2026 ›, and Month · Quarter · Year · Custom. Custom picks its days with a plain form. */
function PeriodBar({ period, today }: { period: Period; today: string }) {
  const unit = unitOf[period.kind];
  const title = periodTitle(period, today);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="-ml-2 flex items-center gap-1">
          <Button asChild variant="ghost" size="icon">
            <Link href={periodHref(shiftPeriod(period, -1), today)} aria-label={`Previous ${unit}`}>
              <ChevronLeft className="size-5" aria-hidden />
            </Link>
          </Button>
          {/* "This month" as Activity's chips name it, the dates under it; a period no chip names is its dates. */}
          <h2 className="flex min-w-0 flex-col">
            {title.name ? (
              <>
                <span data-testid="period-name" className="text-title font-semibold">
                  {title.name}
                </span>
                <span data-testid="period" className="text-caption text-muted-foreground tabular-nums">
                  {title.dates}
                </span>
              </>
            ) : (
              <span data-testid="period" className="text-title font-semibold tabular-nums">
                {title.dates}
              </span>
            )}
          </h2>
          <Button asChild variant="ghost" size="icon">
            <Link href={periodHref(shiftPeriod(period, 1), today)} aria-label={`Next ${unit}`}>
              <ChevronRight className="size-5" aria-hidden />
            </Link>
          </Button>
        </div>
        <div className="flex items-center gap-3">
        <nav aria-label="Period" className="flex rounded-xl bg-secondary p-[3px]">
          {periodKinds.map((k) => {
            const on = period.kind === k.value;
            return (
              <Link
                key={k.value}
                href={periodHref(switchPeriod(period, k.value, today), today)}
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
          {/* On a laptop, a payment your bank won't show is one click away here too (on a phone it's on Activity). */}
          <AddRowButton className="hidden lg:inline-flex" label="Add payment" />
        </div>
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

/**
 * Accounts & settings on a phone (Categories inside it): a gear in Home's header, since the bottom bar holds five
 * places and these aren't daily. A laptop has Accounts in its sidebar, so no gear there.
 */
function SettingsGear() {
  return (
    <Link
      href="/accounts"
      aria-label="Accounts & settings"
      data-testid="settings-gear"
      className="tap -mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring md:hidden"
    >
      <Settings className="size-[22px]" strokeWidth={1.5} aria-hidden />
    </Link>
  );
}
