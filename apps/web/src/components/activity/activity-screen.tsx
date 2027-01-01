"use client";

import { CalendarDays, ChevronRight, GitCompareArrows, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { AddRowButton } from "@/components/activity/added-row-sheet";
import { ActivityList } from "@/components/activity/activity-list";
import { Chip, DatesSheet, FiltersSheet } from "@/components/activity/filters-sheet";
import { RowBeside } from "@/components/activity/row-beside";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { inputClass } from "@/components/sheet";
import { ConnectFirst } from "@/components/accounts/connect-first";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { countOf, formatCount } from "@/lib/counts";
import { formatDay, formatRange } from "@/lib/dates";
import { countedHeading, placeLabel } from "@/lib/tab/home";
import { rangeWords } from "@/lib/tab/period";
import { draftLine } from "@/lib/tab/review";
import { useScreenFailed, useTabSaving, useTabStore, useTabView } from "@/lib/tab/store";
import { useLaptop } from "@/lib/laptop";
import { useToday } from "@/lib/tab/today";
import {
  ACTIVITY_MOST,
  ACTIVITY_PAGE,
  activeFilterCount,
  amountWords,
  categoryName,
  NO_CATEGORY,
  filtersFrom,
  filtersToQuery,
  noFilters,
  orderOf,
  placeOf,
  rowById,
  sorts,
  stepFrom,
  type Place,
  views,
  type Filters,
} from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** How long the search box waits for you to stop typing before it reads the list again, in ms. */
const TYPING = 150;
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * Every row, newest first, grouped by day: the place to browse and fix
 * anything. (New rows are reviewed one card at a time, in To review: /review.)
 * On a laptop, J and K move through the list, Enter or O opens a row and S
 * opens Split; the selected row sits beside the list.
 */
export function ActivityScreen() {
  const tab = useTabView();
  const store = useTabStore();
  const laptop = useLaptop();
  const today = useToday();
  const thisYear = today.slice(0, 4);
  // Each payment's answer from To review not saved yet, in words: its row says so, and its numbers stay what's saved.
  const unsaved = useMemo(
    () => new Map(tab.drafts.filter((d) => d.status !== "dropped").map((d) => [d.rowId, d.status === "look" ? "look again" : (draftLine(tab, d.rowId, d.draft, thisYear)?.what ?? "")])),
    [tab, thisYear],
  );
  const saving = useTabSaving();
  // The list for these filters couldn't be read: say so, with Try again, never loading bars for good.
  const failed = useScreenFailed();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fromAddress = useMemo(() => filtersFrom(new URLSearchParams(params.toString())), [params]);
  // With a sheet open over the list (Split from S), the address is the sheet's: the list keeps the filters it had.
  const onList = pathname === "/activity";
  const [kept, setKept] = useState(fromAddress);
  if (onList && kept !== fromAddress) setKept(fromAddress);
  const filters = onList ? fromAddress : kept;
  // The address is the one source of truth for the filters, search included: every change
  // writes it at once, without a trip to the server (Next keeps useSearchParams in step).
  const search = filters.q;
  // The search box itself is uncontrolled: Next updates the address in a transition, and a text
  // box tied to a transition loses its caret and fast keystrokes. It's set by hand when the
  // address changes from outside (the Activity tab, Back) or by Clear filters.
  const searchBox = useRef<HTMLInputElement | null>(null);
  /**
   * The filters this screen last asked for, newest first in `asked`. React (and Next's own copy
   * of the address) can lag them by a keystroke, so they, not the render, are what the next
   * change builds on. A committed address that's none of them came from outside (the Activity
   * tab, Back), and then the box and `latest` follow it.
   */
  const latest = useRef(filters);
  const asked = useRef<string[]>([filtersToQuery(filters)]);
  // A navigation from outside adds a history entry (the Activity tab) or moves through them (Back).
  const historyLength = useRef(0);
  const movedThroughHistory = useRef(false);
  useEffect(() => {
    historyLength.current = window.history.length;
    const onPop = () => (movedThroughHistory.current = true);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    const here = filtersToQuery(filters);
    const outside =
      movedThroughHistory.current || window.history.length !== historyLength.current || !asked.current.includes(here);
    movedThroughHistory.current = false;
    historyLength.current = window.history.length;
    if (outside) {
      latest.current = filters;
      asked.current = [here];
      if (searchBox.current && searchBox.current.value !== filters.q) searchBox.current.value = filters.q;
    } else if (here === asked.current.at(-1)) {
      asked.current = [here];
    }
  }, [filters]);
  const shown = filters;
  const query = filtersToQuery(shown);
  // The list for these filters, worked out on the server (only the rows drawn so far come). What's drawn is only ever
  // the list the header names: until the list for new dates, a view or a filter is here, the list says it's finding
  // them (never the last list's rows, or its totals, under the new heading). Only while you type a search does the
  // last list stay, dimmed, so the rows don't blink out at every key; the totals over it wait for the new list (`current`).
  const page = tab.activity;
  const current = page && page.query === query ? page : null;
  const typed = !!page && !current && filtersToQuery({ ...filtersFrom(new URLSearchParams(page.query)), q: filters.q }) === query;
  const drawnPage = current ?? (typed ? page : null);
  const rows = useMemo(() => (drawnPage ? drawnPage.ids.flatMap((id) => rowById(tab, id) ?? []) : []), [drawnPage, tab]);
  // The order of the list on screen is its page's own: while the list for a new order is on its way, the last one
  // stays, drawn (months, or biggest first) and stepped through (J, K) the way its rows are sorted.
  const listSort = drawnPage ? filtersFrom(new URLSearchParams(drawnPage.query)).sort : filters.sort;
  // The row you picked (a click, J or K, using the panel), by id. An edit that takes it out of the list (a filter
  // it no longer matches) leaves it beside the list, saying Saved with Undo, and J and K go on from where it would
  // sort (`stepFrom`). A row you added follows its next version (`RowBeside`).
  // Its place in the list's order is kept with it, so J and K know where it was even once it's gone (a row you
  // added and deleted beside the list).
  const [picked, setPickedRow] = useState<{ id: string; place: Place } | null>(null);
  const setPicked = (id: string | null) => {
    if (id === picked?.id) return;
    const view = id ? rowById(tab, id) : undefined;
    setPickedRow(view ? { id: view.row.id, place: placeOf(view) } : null);
  };
  const selected = picked ? rows.findIndex((v) => v.row.id === picked.id) : -1;
  // Set by J and K: the row they pick, to take focus once it's drawn.
  const focusPicked = useRef<string | null>(null);
  // Years of history are thousands of payments: the server sends a page at a time, the next as you near its end.
  const drawn = rows;
  const count = drawnPage?.count ?? 0;
  const more = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void store.more();
    }, { rootMargin: "800px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [store, drawn.length, count]);
  // The list on screen is for these filters, these many rows drawn, and the row beside it: the screen the store reads
  // again after a change. New filters read the list again (the search once you stop typing); a pick only says which row.
  const besideId = picked?.id ?? rows[0]?.row.id ?? null;
  const drawnCount = page && page.query === query ? Math.max(page.ids.length, ACTIVITY_PAGE) : ACTIVITY_PAGE;
  useEffect(() => {
    const next = { screen: "activity" as const, query, rows: drawnCount, beside: picked?.id ?? null };
    const typing = page !== null && page.query !== query && filtersFrom(new URLSearchParams(page.query)).q !== filters.q;
    if (!typing) {
      void store.setScreen(next);
      return;
    }
    const wait = window.setTimeout(() => void store.setScreen(next), TYPING);
    return () => window.clearTimeout(wait);
  }, [store, query, drawnCount, picked?.id, page, filters.q]);
  // Matches to pick wait in To review; the list says so, once.
  // Only on the whole list: never above a list a filter, a search or one of Home's numbers narrowed (it's about other rows).
  const whole = filters.view === "all" && !filters.q.trim() && activeFilterCount(filters) === 0 && !filters.from && !filters.to && filters.counts === null && filters.groups === null;
  const askIds = whole ? [...Object.keys(tab.ties), ...Object.keys(tab.pendingPicks)] : [];
  const asks = askIds.length;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [datesOpen, setDatesOpen] = useState(false);
  const listRef = useRef<HTMLUListElement | null>(null);

  /** Changes some filters, over the newest ones asked for and what's in the box. Writes the address at once. */
  const go = (patch: Partial<Filters>) => {
    setPicked(null);
    const box = searchBox.current;
    const next: Filters = { ...latest.current, q: box?.value ?? latest.current.q, ...patch };
    if (box && box.value !== next.q) box.value = next.q;
    latest.current = next;
    const query = filtersToQuery(next);
    asked.current.push(query);
    window.history.replaceState(null, "", `${pathname}${query}`);
  };

  const onSearch = (q: string) => go({ q });

  const hrefOf = (rowId: string, hash = "") => `/activity/${encodeURIComponent(rowId)}${query}${hash}`;

  const splitHref = (rowId: string) => `/activity/${encodeURIComponent(rowId)}/split?back=${encodeURIComponent(`/activity${query}`)}`;

  // J/K/Enter/O/S on a laptop keyboard.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      const list = rows;
      const at = selected;
      const key = event.key.toLowerCase();
      if (key === "j" || key === "k") {
        event.preventDefault();
        // One row on; nowhere to go (past either end, an empty list) moves nothing, so the row beside the list stays.
        const next = list[stepFrom(list, picked?.place, key, orderOf(listSort))];
        // Past the last row drawn: the next page, then the row after it.
        if (!next) {
          if (key === "j" && drawn.length < count) void store.more();
          return;
        }
        focusPicked.current = next.row.id;
        setPicked(next.row.id);
        return;
      }
      // A row you've moved focus to (Tab) is the one the keys act on; otherwise the selected one.
      const focused = event.target instanceof HTMLElement && event.target.hasAttribute("data-row-link") ? event.target.closest("[data-row-id]")?.getAttribute("data-row-id") : null;
      const current = focused ? list.find((v) => v.row.id === focused) : list[at];
      if (!current) return;
      // Enter on a button or link of its own (Filters, a ✓) does that thing, not ours.
      const onRow = event.target === document.body || !!focused;
      if (event.key === "Enter" && !onRow) return;
      if (event.key === "Enter" || key === "o") {
        event.preventDefault();
        router.push(hrefOf(current.row.id));
      } else if (key === "s") {
        event.preventDefault();
        router.push(splitHref(current.row.id));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // J and K bring the row they pick into focus and view, once, right after that pick (every pick is a new `picked`):
  // never when the data changes under it (an edit in the panel beside the list, a live refresh), so focus stays where
  // you are, typing a note included.
  useEffect(() => {
    const id = focusPicked.current;
    focusPicked.current = null;
    if (!id) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"] [data-row-link]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  }, [picked]);

  const filterCount = activeFilterCount(filters);
  // Home's numbers open the rows they add up (`counts`, `groups`): filters too, though the Filters sheet doesn't set them.
  // Narrowed at all (dates included: the badge leaves them out, the list's own line doesn't).
  const anyFilter = filterCount > 0 || !!filters.from || !!filters.to || search.trim() !== "" || filters.counts !== null || filters.groups !== null || filters.place !== null;
  const heading = countedHeading(tab, filters, page?.placeName ?? null);
  // What every row that matches adds up to (the ledger's totals for exactly those rows, on the server), so a number on
  // Home matches its list.
  const listed = current?.listed;
  // What the list covers: its first and last day, with the years when they aren't this one.
  const span = current?.span ? formatRange(current.span.first, current.span.last, thisYear) : null;
  // Each filter that's on, by name, and what taking it off leaves.
  const personNameOf = (id: string) => tab.state.ledger.people.find((p) => p.id === id)?.name ?? "Someone";
  const dated = !!(filters.from || filters.to);
  const onFilters: { key: string; label: string; off: Partial<Filters> }[] = [
    ...(filters.account ? [{ key: "account", label: tab.state.accounts.find((a) => a.id === filters.account)?.name ?? "An account", off: { account: null } }] : []),
    ...(filters.category
      ? [
          {
            key: "category",
            label: filters.category === NO_CATEGORY ? "No category" : `${categoryName(tab.state, filters.category)}${filters.own ? ", not in a subcategory" : ""}`,
            off: { category: null, own: false },
          },
        ]
      : []),
    // A place Insights opened: one merchant, however the bank writes its name.
    ...(filters.place ? [{ key: "place", label: placeLabel(page, filters.place), off: { place: null } }] : []),
    ...(filters.type ? [{ key: "type", label: filters.type, off: { type: null } }] : []),
    ...(filters.person ? [{ key: "person", label: personNameOf(filters.person), off: { person: null } }] : []),
    ...(filters.amount ? [{ key: "amount", label: amountWords(filters.amount), off: { amount: null } }] : []),
    // Not a filter (it narrows nothing), but it's on, so it says so and one tap puts the list back in date order.
    ...(filters.sort !== "date" ? [{ key: "sort", label: sorts.find((o) => o.value === filters.sort)?.label ?? "", off: { sort: "date" as const } }] : []),
  ];
  const viewLabel = views.find((v) => v.value === filters.view)?.label;
  // The header names what's shown: the search, the view, the dates and each filter, then how many and when.
  const what = [
    filters.q.trim() ? `“${filters.q.trim()}”` : null,
    filters.view !== "all" ? viewLabel : null,
    dated ? rangeWords(filters.from, filters.to, today) : null,
    // The order isn't named: it narrows nothing, and its own chip says it.
    ...onFilters.filter((f) => f.key !== "sort").map((f) => f.label),
  ].filter(Boolean);
  // The list for other filters is on its way from the server, or couldn't be read: the header says which, never the last list's count.
  const summary = [what.length ? what.join(" · ") : heading ? heading.title : "All payments", ...(page && !current ? [failed ? "Couldn't load" : "Finding…"] : [countOf(count, "payment"), span])].filter(Boolean).join(" · ");
  const beforeNote = (
    <p data-testid="before-tab-note" className="rounded-xl bg-secondary px-3 py-2 text-caption text-muted-foreground">
      Before {formatDay(tab.state.startDate, thisYear)}, a week before you connected: shown as the bank labeled them. You can still open and change any of
      them.
    </p>
  );

  return (
    <div className="grid gap-x-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start 2xl:grid-cols-[minmax(0,1fr)_26rem]">
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Activity"
        subtitle={
          <span data-testid="activity-summary">{summary}</span>
        }
        action={
          <div className="flex items-center gap-3">
            {/* A change is on its way to the server: don't close the tab yet. */}
            {saving && (
              <span data-testid="saving" className="text-caption text-muted-foreground">
                Saving…
              </span>
            )}
            {/* A payment your bank won't show (cash, or another way), to split and link paybacks to. */}
            <AddRowButton />
          </div>
        }
      />

      {heading && (
        <p data-testid="counted-heading" className="-mt-2 text-pretty">
          <span className="font-semibold">
            {heading.title}: <span data-testid="counted-amount">{listed ? <Money cents={listed[heading.counted]} /> : "…"}</span>
          </span>
          <span className="text-muted-foreground"> · {heading.meaning}</span>
        </p>
      )}

      <div className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search payments</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            ref={searchBox}
            defaultValue={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search payments"
            className={cn(inputClass, "pl-9")}
          />
        </label>
        <Button variant="outline" onClick={() => setSheetOpen(true)} aria-label={`Filters${filterCount ? `, ${filterCount} on` : ""}`}>
          <SlidersHorizontal aria-hidden />
          <span>Filters</span>
          {filterCount > 0 && (
            <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[0.6875rem] text-primary-foreground tabular-nums">
              {filterCount}
            </span>
          )}
        </Button>
      </div>

      {/* The chips wrap onto another line rather than scroll: none is ever cut at the edge or behind a scrollbar. */}
      <div role="group" aria-label="Show" data-testid="chip-row" className="flex flex-wrap gap-2">
        {/* When: one tap opens This week, Last month… (the same periods as Home's) or any days. */}
        <Chip on={dated} onClick={() => setDatesOpen(true)} data-testid="dates-chip" aria-label={`Dates: ${rangeWords(filters.from, filters.to, today)}. Change`}>
          <CalendarDays className="size-4" aria-hidden />
          {rangeWords(filters.from, filters.to, today)}
        </Chip>
        {dated && (
          <button
            type="button"
            data-testid="filter-chip"
            onClick={() => go({ from: null, to: null })}
            aria-label={`${rangeWords(filters.from, filters.to, today)}: take this filter off`}
            className="tap -ml-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
        {/* The filters that are on, each one tap to take off: first after the dates, so on a phone they're in view, never scrolled off. */}
        {onFilters.map((f) => (
          <button
            key={f.key}
            type="button"
            data-testid="filter-chip"
            onClick={() => go(f.off)}
            aria-label={`${f.label}: take this filter off`}
            className="tap inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-primary-soft px-3 text-caption font-medium text-primary-soft-foreground"
          >
            <span className="max-w-[13rem] truncate">{f.label}</span>
            <X className="size-3.5 shrink-0" aria-hidden />
          </button>
        ))}
        {views.map((v) => (
          <Chip key={v.value} on={filters.view === v.value} onClick={() => go({ view: v.value })}>
            {v.label}
          </Chip>
        ))}
      </div>

      {anyFilter ? (
        <div className="-mt-2 flex items-start justify-between gap-3 text-caption text-muted-foreground">
          <span data-testid="list-totals" className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-1.5">
            {/* Under one of Home's numbers, its line above already says what these rows add up to; the header says how many. */}
            {!heading && (
              <>
                <span className="inline-flex items-baseline gap-1">
                  <Term name="yourSpend" label="your spend" />
                  <span data-testid="list-your-spend" className="font-medium text-foreground">{listed ? <Money cents={listed.yourSpend} /> : "…"}</span>
                </span>
                <span aria-hidden>·</span>
                <span className="inline-flex items-baseline gap-1">
                  <Term name="totalPaid" label="total paid" />
                  <span data-testid="list-total-paid" className="font-medium text-foreground">{listed ? <Money cents={listed.totalPaid} /> : "…"}</span>
                </span>
              </>
            )}
          </span>
          <button
            type="button"
            className="tap inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 font-medium text-link"
            onClick={() => {
              // The filters go; the view and the order are how you're looking, and stay.
              go({ ...noFilters, view: latest.current.view, sort: latest.current.sort });
            }}
          >
            <X className="size-3.5" aria-hidden />
            Clear filters
          </button>
        </div>
      ) : null}

      {asks > 0 && (
        <Link
          href={`/review?row=${encodeURIComponent(askIds[0] ?? "")}`}
          data-testid="asks-banner"
          className="press flex items-center gap-3 rounded-2xl bg-attention-soft/70 p-4 text-left hover:bg-attention-soft"
        >
          <GitCompareArrows className="size-4 shrink-0 text-attention" aria-hidden />
          <span className="flex-1">
            <span className="font-medium">{asks === 1 ? "1 payment needs" : `${formatCount(asks)} payments need`} you to pick what it matches</span>
            <span className="block text-caption text-muted-foreground">Tab won&apos;t guess which payment is the same money. It waits in To review.</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Link>
      )}

      {!tab.anyRows && tab.state.accounts.length === 0 ? (
        <ConnectFirst title="Your spending lands here">
          <p>Connect a card or Venmo and every payment shows up, sorted by category and ready to split with friends.</p>
        </ConnectFirst>
      ) : !tab.anyRows ? (
        // An account but no payments yet: still syncing, or a login that needs you (Accounts says which). No second Connect.
        <EmptyState
          title="No payments yet"
          action={
            <Button asChild variant="outline">
              <Link href="/accounts">Check Accounts</Link>
            </Button>
          }
        >
          <p>They show up here as your banks send them. If a login needs reconnecting, Accounts says so.</p>
        </EmptyState>
      ) : page && !current && failed ? (
        <div data-testid="list-failed">
          <ErrorState
            title="Couldn't load these payments"
            action={
              <Button variant="outline" onClick={() => void store.setScreen({ screen: "activity", query, rows: drawnCount, beside: picked?.id ?? null })}>
                Try again
              </Button>
            }
          >
            <p>Check your connection and try again.</p>
          </ErrorState>
        </div>
      ) : page && !drawnPage ? (
        // The list for new dates, a view or a filter is on its way: say so, never the last list's rows under the new heading.
        <div data-testid="finding-rows">
          <LoadingState rows={5} label="Finding payments" />
        </div>
      ) : !drawnPage || count === 0 ? (
        <EmptyState title="Nothing matches">
          <p>Try another search, or clear the filters.</p>
        </EmptyState>
      ) : (
        <div aria-busy={!current} className={cn("transition-opacity duration-150", !current && "opacity-60")}>
        <ActivityList
          tab={tab}
          page={drawnPage}
          drawn={drawn}
          selected={selected}
          besideId={laptop ? besideId : null}
          hrefOf={hrefOf}
          onSelect={(i) => setPicked(rows[i]?.row.id ?? null)}
          onReveal={(needed) => store.setScreen({ screen: "activity", query, rows: Math.min(Math.max(needed + ACTIVITY_PAGE, drawn.length), count, ACTIVITY_MOST), beside: picked?.id ?? null })}
          counted={heading?.counted ?? "yourSpend"}
          person={filters.person}
          unsaved={unsaved}
          startNote={beforeNote}
          listRef={listRef}
          sort={listSort}
        />
        </div>
      )}
      {current && drawn.length < count && (
        <div ref={more} data-testid="more-rows" className="py-4 text-center text-caption text-muted-foreground">
          Showing {formatCount(drawn.length)} of {formatCount(count)}…
        </div>
      )}

      <p className="hidden flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground md:flex">
        <span>
          <Kbd>J</Kbd> <Kbd>K</Kbd> move
        </span>
        <span>
          <Kbd>Enter</Kbd> <Kbd>O</Kbd> open
        </span>
        <span>
          <Kbd>S</Kbd> split
        </span>
      </p>

      <DatesSheet
        open={datesOpen}
        onOpenChange={setDatesOpen}
        filters={shown}
        onApply={(dates) => {
          setDatesOpen(false);
          go(dates);
        }}
      />

      <FiltersSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filters={shown}
        tab={tab}
        onApply={(next) => {
          setSheetOpen(false);
          // The sheet sets every filter, the status (the view) and the order; the search stays as it is now.
          const { q: _q, ...rest } = next;
          go(rest);
        }}
      />
    </div>
    {besideId && laptop && (
      // The picked row beside the list on a laptop: all of it, as its own screen shows it, editable here.
      // Only on a laptop: a phone never draws it (nor reads its history), even hidden.
      <RowBeside
        rowId={besideId}
        hrefOf={hrefOf}
        // Using the panel pins its row (the first one shown is picked the moment you touch it), so it stays when an edit takes it out of the list.
        onUse={setPicked}
        onMoved={setPicked}
      />
    )}
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border bg-card px-1 font-sans text-[0.6875rem] font-medium">
      {children}
    </kbd>
  );
}
