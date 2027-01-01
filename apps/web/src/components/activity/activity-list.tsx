"use client";

import { ME, type Counted } from "@tab/ledger";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { MerchantTile } from "@/components/avatar";
import { CategoryDot } from "@/components/category-dot";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { RowBadge } from "@/components/row-badge";
import { Sheet } from "@/components/sheet";
import { formatDay, formatMonth, shortMonth } from "@/lib/dates";
import { accountWords } from "@/lib/labels/state";
import { isLaptop } from "@/lib/laptop";
import type { ActivityPage, TabView } from "@/lib/tab/screen";
import { useThisYear } from "@/lib/tab/today";
import { badgesOf, byDay, byMonth, peopleOn, shortName, type RowView } from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** What a month's header adds up, in words: the number the list is about. */
const countedLabels: Record<Counted, string> = { yourSpend: "your spend", totalPaid: "total paid", paidForOthers: "paid for others", pending: "pending" };

/**
 * The columns: a phone's tile · who and what · amount; a laptop's table, Date · Name · Category · People ·
 * Amount, with Account too on a wide screen. One row of markup for both (the phone's inner boxes are `contents` on a laptop), so a
 * list never has two copies of a row.
 */
const columns =
  "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 lg:grid-cols-[5.75rem_minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,0.9fr)_7.5rem] lg:gap-x-4 min-[90rem]:grid-cols-[5.75rem_minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)_7.5rem]";
/** The Account column, only where the table has room for it (the row beside the list names its account). */
const accountColumn = "hidden min-[90rem]:block";

/**
 * Activity's list: a month at a time, each under a sticky header with the month and what it adds up to
 * (tap it to jump to another month), then the days. On a laptop, a dense table with a sticky header; a
 * click shows the row beside the list (`onSelect`), and Enter or Open opens its own screen.
 */
export function ActivityList({
  tab,
  page,
  drawn,
  selected,
  besideId,
  hrefOf,
  onSelect,
  onReveal,
  counted,
  person,
  unsaved,
  startNote,
  listRef,
}: {
  tab: TabView;
  /** The list as the server worked it out: every month with a match, its count and what it adds up to. */
  page: ActivityPage;
  /** The rows drawn so far (the first pages of the list). */
  drawn: RowView[];
  selected: number;
  /** The row shown beside the list on a laptop. */
  besideId: string | null;
  hrefOf: (rowId: string) => string;
  onSelect: (index: number) => void;
  /** Draw at least this many rows (a jump to a month further down): done once they're here. */
  onReveal: (count: number) => Promise<void>;
  /** What a month's header adds up: Home's number the list is about, else your spend (said only when some month adds to it). */
  counted: Counted;
  /** The person filter: each row says that person's share. */
  person: string | null;
  /** Each payment's answer from To review not saved yet, in words ("" when it has none to say). */
  unsaved: Map<string, string>;
  /** The note above the first row from before your start date. */
  startNote: React.ReactNode;
  listRef: React.RefObject<HTMLUListElement | null>;
}) {
  const thisYear = useThisYear();
  const months = page.months;
  // What each month's rows add up to (the ledger's totals for exactly those rows, on the server), so a month says what Home would.
  const monthTotals = useMemo(() => {
    const each = new Map(months.map((m) => [m.month, m.counted[counted]]));
    // A list that never adds to the number (transfers, paybacks, income) says nothing, rather than $0.00 on every month.
    return [...each.values()].some((cents) => cents !== 0) ? each : new Map<string, number>();
  }, [months, counted]);
  const position = useMemo(() => new Map(drawn.map((v, i) => [v.row.id, i])), [drawn]);
  const [picking, setPicking] = useState(false);
  // The month picked, until the picker has closed and the list can scroll to it.
  const jump = useRef<string | null>(null);
  // Once the picker has closed (and handed the page its scroll back), bring the month picked to the top.
  useEffect(() => {
    const month = jump.current;
    if (picking || !month) return;
    jump.current = null;
    const header = document.getElementById(`month-${month}`);
    header?.scrollIntoView({ block: "start" });
    header?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [picking]);

  const drawnMonths = byMonth(drawn);
  // The note on rows from before your start date sits above the first day of them.
  const firstBeforeDay = drawn.find((v) => v.row.beforeTab)?.date;

  return (
    <>
      <div className="flex flex-col">
        {/* The laptop table's column names, sticky over the list. */}
        <div aria-hidden className={cn(columns, "sticky top-0 z-20 hidden h-9 border-b bg-background text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase lg:grid")}>
          <span>Date</span>
          <span>Name</span>
          <span className={accountColumn}>Account</span>
          <span>Category</span>
          <span>People</span>
          <span className="text-right">Amount</span>
        </div>
        <ul ref={listRef} aria-label="Rows" className="flex flex-col gap-4 lg:gap-0">
          {drawnMonths.map((m) => {
            const all = months.find((x) => x.month === m.month);
            const count = all?.count ?? m.rows.length;
            const amount = monthTotals.get(m.month);
            return (
              <li key={m.month} id={`month-${m.month}`} data-testid="month" data-month={m.month} className="flex scroll-mt-0 flex-col gap-2 lg:scroll-mt-9 lg:gap-0">
                <div className="sticky top-0 z-10 -mx-4 flex min-h-11 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur-sm md:mx-0 md:px-0 lg:top-9">
                  <button
                    type="button"
                    data-testid="month-header"
                    onClick={() => setPicking(true)}
                    aria-label={`${formatMonth(m.month)}, ${count === 1 ? "1 payment" : `${count} payments`}. Jump to another month`}
                    className="tap -ml-2 inline-flex h-10 items-center gap-1 rounded-md px-2 font-semibold outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
                  >
                    {formatMonth(m.month)}
                    <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
                  </button>
                  {amount !== undefined && (
                    <span data-testid="month-total" className="text-caption text-muted-foreground">
                      <Term name={counted} label={countedLabels[counted]} />{" "}
                      <Money cents={amount} className="font-medium text-foreground" />
                    </span>
                  )}
                </div>
                <ul className="flex flex-col gap-4 lg:gap-0">
                  {byDay(m.rows).map((day) => {
                    const note = day.date === firstBeforeDay;
                    return (
                      <li key={day.date} className="flex flex-col gap-1 lg:gap-0">
                        {note && <div className="py-2">{startNote}</div>}
                        <h3 className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase lg:sr-only">
                          {formatDay(day.date, thisYear, { weekday: true })}
                        </h3>
                        <ul className="divide-y border-b lg:border-b-0">
                          {day.rows.map((view) => {
                            const i = position.get(view.row.id) ?? -1;
                            return (
                              <ActivityRow
                                key={view.row.id}
                                tab={tab}
                                view={view}
                                href={hrefOf(view.row.id)}
                                selected={i === selected}
                                beside={view.row.id === besideId}
                                onSelect={() => onSelect(i)}
                                person={person}
                                unsaved={unsaved.get(view.row.id) ?? null}
                              />
                            );
                          })}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      </div>

      <Sheet
        open={picking}
        onOpenChange={setPicking}
        title="Jump to a month"
        onCloseAutoFocus={(event) => {
          // Not back to the header that opened it: to the month picked (below, once the picker is gone).
          if (jump.current) event.preventDefault();
        }}
      >
        <MonthPicker
          months={months.map((m) => ({ month: m.month, count: m.count }))}
          onPick={async (month) => {
            // Draw every row down to the month's first (read from the server when it isn't drawn yet), so it's there to
            // scroll to once the picker closes.
            const at = months.findIndex((m) => m.month === month);
            const first = months.slice(0, Math.max(0, at)).reduce((sum, m) => sum + m.count, 0);
            await onReveal(first + 1);
            jump.current = month;
            setPicking(false);
          }}
        />
      </Sheet>
    </>
  );
}

/** Every month the list has, newest first, by year: how many payments each holds. */
function MonthPicker({ months, onPick }: { months: { month: string; count: number }[]; onPick: (month: string) => Promise<void> }) {
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))];
  // A month far down is read from the server first: the tile you tapped says so until it's there.
  const [going, setGoing] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4">
      {years.map((year) => (
        <section key={year} aria-label={year} className="flex flex-col gap-2">
          <h3 className="text-caption font-medium text-muted-foreground">{year}</h3>
          <ul className="grid grid-cols-3 gap-2">
            {months
              .filter((m) => m.month.startsWith(year))
              .map((m) => (
                <li key={m.month}>
                  <button
                    type="button"
                    onClick={() => {
                      setGoing(m.month);
                      void onPick(m.month).finally(() => setGoing(null));
                    }}
                    aria-busy={going === m.month}
                    aria-label={`${formatMonth(m.month)}, ${m.count === 1 ? "1 payment" : `${m.count} payments`}`}
                    className="tap press flex h-14 w-full flex-col items-center justify-center rounded-xl bg-secondary text-secondary-foreground outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring"
                  >
                    <span className="font-medium">{shortMonth(m.month)}</span>
                    <span className="text-[0.75rem] text-muted-foreground tabular-nums">{going === m.month ? "Opening…" : m.count}</span>
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * One row of Activity: on a phone, the merchant, its account, category and who it's split with, and the
 * amount with its badges; on a laptop, a table row. With a person filter on, that person's share.
 */
function ActivityRow({
  tab,
  view,
  href,
  selected,
  beside,
  onSelect,
  person,
  unsaved,
}: {
  tab: TabView;
  view: RowView;
  href: string;
  selected: boolean;
  /** Shown beside the list on a laptop. */
  beside: boolean;
  onSelect: () => void;
  person: string | null;
  /** Its answer from To review, not saved yet: said under its name on both widths. */
  unsaved: string | null;
}) {
  const thisYear = useThisYear();
  const { row, labels, category } = view;
  const { state } = tab;
  const counted = labels.type === "Spending" || labels.type === "Refund" || labels.type === "Income";
  // "Added by you · Cash" for a row you added: it's on no account.
  const accountName = accountWords(view.account, row) || "Unknown account";
  const detail = [accountName, labels.type !== "Spending" ? labels.type : null].filter(Boolean).join(" · ");
  const badges = badgesOf(view);
  // A laptop's columns already say transfer, payback and who it's split with: there, only the badges they don't.
  const inColumns = (kind: string) => kind === "transfer" || kind === "payback" || kind === "split";
  const people = peopleOn(state, view).map((id) => shortName(state, id));
  const split = (labels.type === "Spending" || labels.type === "Refund") && labels.shares.some((s) => s.person !== ME) && labels.shares.some((s) => s.person === ME);
  const share = person ? labels.shares.find((s) => s.person === person) : undefined;
  return (
    <li data-testid="activity-row" data-row-id={row.id} data-selected={selected || undefined} data-beside={beside || undefined} className={cn("bg-background", selected && "bg-accent", beside && "lg:bg-accent")}>
      <Link
        href={href}
        data-row-link
        onClick={(e) => {
          // On a laptop a click shows the row beside the list; a new tab, or Enter, still opens its own screen.
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !isLaptop()) return;
          e.preventDefault();
          onSelect();
        }}
        className={cn(columns, "min-h-15 rounded-lg py-3 pr-1 pl-1 outline-none focus-visible:bg-accent lg:min-h-11 lg:py-2 lg:hover:bg-accent/60", view.asBankLabeled && "text-muted-foreground")}
      >
        <span data-testid="row-date" className="hidden text-caption tabular-nums text-muted-foreground lg:block">
          {formatDay(view.date, thisYear)}
        </span>
        <span className="contents lg:flex lg:min-w-0 lg:items-center lg:gap-2.5">
          <MerchantTile name={row.name} logoUrl={row.logoUrl} className={cn("lg:size-7 lg:rounded-lg lg:text-[0.75rem]", view.asBankLabeled && "opacity-60")} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-medium">
              {row.name}
              {view.knownAs && <span className="font-normal text-muted-foreground"> → {view.knownAs}</span>}
              {row.venmoNote && <span className="font-normal text-muted-foreground"> · “{row.venmoNote}”</span>}
            </span>
            {/* A phone's second line: account, category and who it's split with. On a laptop each is a column. */}
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground lg:hidden">
              <span className="truncate">{detail}</span>
              {counted && (
                <>
                  <span aria-hidden>·</span>
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <CategoryDot color={category?.color} />
                    <span className="truncate">{category?.name ?? "No category"}</span>
                  </span>
                </>
              )}
              {split && people.length > 0 && (
                <>
                  <span aria-hidden>·</span>
                  <span data-testid="row-people" className="min-w-0 shrink truncate">
                    with {people.join(", ")}
                  </span>
                </>
              )}
            </span>
            {/* Its answer from To review, not saved yet: under its name on both widths. */}
            {unsaved !== null && (
              <span data-testid="row-unsaved" className="flex min-w-0 items-center gap-1.5 text-caption font-medium text-attention">
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-attention" />
                <span className="truncate">Not saved yet{unsaved ? `: ${unsaved}` : ""}</span>
              </span>
            )}
          </span>
        </span>
        <span className={cn(accountColumn, "truncate text-caption text-muted-foreground")} title={accountName}>
          {accountName}
        </span>
        {/* The category; a transfer or a payback has none, so its type stands there instead. */}
        <span className="hidden min-w-0 items-center gap-1.5 text-caption lg:inline-flex">
          {counted ? (
            <>
              <CategoryDot color={category?.color} />
              <span className="truncate">
                {labels.type !== "Spending" && <span className="text-muted-foreground">{labels.type} · </span>}
                {category?.name ?? "No category"}
              </span>
            </>
          ) : (
            <span className="truncate text-muted-foreground">{labels.type}</span>
          )}
        </span>
        <span data-testid="row-people-column" className="hidden truncate text-caption lg:block">
          {people.join(", ")}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 lg:gap-0.5">
          <Money
            cents={row.amount}
            currency={row.currency}
            signed
            colorIn={!view.asBankLabeled}
            className={cn("font-medium", (labels.type === "Transfer" || view.asBankLabeled) && "text-muted-foreground")}
          />
          {/* One set of badges for both widths, under the amount. */}
          <span className="flex flex-wrap justify-end gap-1">
            {badges.map((badge) => (
              <RowBadge key={badge.kind} badge={badge} className={cn(inColumns(badge.kind) && "lg:hidden")} />
            ))}
          </span>
          {share && person && (
            <span data-testid="person-share" className="text-caption whitespace-nowrap text-muted-foreground">
              {shortName(state, person)}&apos;s share <Money cents={Math.abs(share.amount)} currency={row.currency} className="text-foreground" />
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
