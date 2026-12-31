"use client";

import { countedIn, NEW_YORK, totals } from "@tab/ledger";
import { ChevronRight, GitCompareArrows, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { AddRowButton } from "@/components/activity/added-row-sheet";
import { Chip, FiltersSheet } from "@/components/activity/filters-sheet";
import { RowItem } from "@/components/activity/row-item";
import { RowPanel } from "@/components/activity/row-panel";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { inputClass } from "@/components/sheet";
import { ConnectFirst } from "@/components/accounts/connect-first";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { yearIn } from "@/lib/dates";
import { countedHeading } from "@/lib/tab/home";
import { draftLine } from "@/lib/tab/review";
import { useTabSaving, useTabView } from "@/lib/tab/store";
import {
  activeFilterCount,
  byDay,
  categoryName,
  NO_CATEGORY,
  filterRows,
  filtersFrom,
  filtersToQuery,
  formatDay,
  startWords,
  noFilters,
  views,
  type Filters,
} from "@/lib/tab/views";
import { cn } from "@/lib/utils";

/** Payments drawn per page of the list. */
const PAGE = 150;

const dayShort = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Nov 20". */
const shortDay = (day: string) => dayShort.format(new Date(`${day}T12:00:00Z`));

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
  // Each payment's answer from To review not saved yet, in words: its row says so, and its numbers stay what's saved.
  const unsaved = useMemo(() => {
    const thisYear = yearIn(new Date());
    return new Map(tab.drafts.filter((d) => d.status !== "dropped").map((d) => [d.rowId, d.status === "look" ? "look again" : (draftLine(tab, d.rowId, d.draft, thisYear)?.what ?? "")]));
  }, [tab]);
  const saving = useTabSaving();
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
  const rows = useMemo(() => filterRows(tab, shown), [tab, shown]);
  const [picked, setSelected] = useState(-1);
  // The selection stays on the list as it shrinks (rows leave To review).
  const selected = Math.min(picked, rows.length - 1);
  // Years of history are thousands of payments: the list draws a page at a time, the next as you near its end.
  const [pages, setPages] = useState(1);
  const drawn = rows.slice(0, Math.max(pages * PAGE, selected + 1));
  const groups = byDay(drawn);
  const more = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setPages((p) => p + 1);
    }, { rootMargin: "800px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [drawn.length, rows.length]);
  // Matches to pick wait in To review; the list says so, once.
  // Only on the whole list: never above a list a filter, a search or one of Home's numbers narrowed (it's about other rows).
  const whole = filters.view === "all" && !filters.q.trim() && activeFilterCount(filters) === 0 && !filters.from && !filters.to && filters.counts === null && filters.groups === null;
  const askIds = whole ? [...Object.keys(tab.ties), ...Object.keys(tab.pendingPicks)] : [];
  const asks = askIds.length;

  const [sheetOpen, setSheetOpen] = useState(false);
  const position = new Map(rows.map((v, i) => [v.row.id, i]));
  const listRef = useRef<HTMLUListElement | null>(null);

  /** Changes some filters, over the newest ones asked for and what's in the box. Writes the address at once. */
  const go = (patch: Partial<Filters>) => {
    setSelected(-1);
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
        const next = Math.max(0, Math.min(list.length - 1, at + (key === "j" ? 1 : -1)));
        setSelected(next);
        return;
      }
      const current = list[at];
      if (!current) return;
      // Enter on a button or link of its own (Filters, a ✓) does that thing, not ours.
      const onRow = event.target === document.body || (event.target instanceof HTMLElement && event.target.hasAttribute("data-row-link"));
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

  // Keep the selected row focused and in view.
  useEffect(() => {
    if (selected < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-selected] [data-row-link]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  }, [selected, rows]);

  const filterCount = activeFilterCount(filters);
  // Home's numbers open the rows they add up (`counts`, `groups`): filters too, though the Filters sheet doesn't set them.
  // Narrowed at all (dates included: the badge leaves them out, the list's own line doesn't).
  const anyFilter = filterCount > 0 || !!filters.from || !!filters.to || search.trim() !== "" || filters.counts !== null || filters.groups !== null;
  const heading = countedHeading(tab, filters);
  // What the rows on screen add up to (the ledger's totals for exactly these rows), so a number on Home matches its list.
  const listed = useMemo(() => totals(tab.state.ledger, { tz: NEW_YORK, rows: new Set(rows.map((v) => v.row.id)) }), [tab, rows]);

  // On a laptop the selected row (J/K, or the first) sits beside the list.
  const panelRow = rows[selected] ?? rows[0];
  // What the list covers: its first and last day.
  const days = rows.map((v) => v.date).sort();
  const span = days.length ? (days[0] === days.at(-1) ? shortDay(days[0] ?? "") : `${shortDay(days[0] ?? "")} – ${shortDay(days.at(-1) ?? "")}`) : null;
  // Each filter that's on, by name, and what taking it off leaves.
  const personNameOf = (id: string) => tab.state.ledger.people.find((p) => p.id === id)?.name ?? "Someone";
  const onFilters: { key: string; label: string; off: Partial<Filters> }[] = [
    ...(filters.from || filters.to ? [{ key: "date", label: filters.from && filters.to ? `${shortDay(filters.from)} – ${shortDay(filters.to)}` : filters.from ? `From ${shortDay(filters.from)}` : `To ${shortDay(filters.to ?? "")}`, off: { from: null, to: null } }] : []),
    ...(filters.account ? [{ key: "account", label: tab.state.accounts.find((a) => a.id === filters.account)?.name ?? "An account", off: { account: null } }] : []),
    ...(filters.category ? [{ key: "category", label: filters.category === NO_CATEGORY ? "No category" : categoryName(tab.state, filters.category), off: { category: null } }] : []),
    ...(filters.type ? [{ key: "type", label: filters.type, off: { type: null } }] : []),
    ...(filters.person ? [{ key: "person", label: personNameOf(filters.person), off: { person: null } }] : []),
  ];

  return (
    <div className="grid gap-x-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Activity"
        subtitle={
          <span data-testid="activity-summary">
            {[views.find((v) => v.value === filters.view)?.label === "All" ? "All payments" : views.find((v) => v.value === filters.view)?.label, `${rows.length}`, span].filter(Boolean).join(" · ")}
          </span>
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
            {heading.title}: <span data-testid="counted-amount"><Money cents={countedIn(listed, heading.counted)} /></span>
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

      <div role="group" aria-label="Show" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 md:mx-0 md:px-0">
        {views.map((v) => (
          <Chip key={v.value} on={filters.view === v.value} onClick={() => go({ view: v.value })}>
            {v.label}
          </Chip>
        ))}
        {/* The filters that are on, each one tap to take off. */}
        {onFilters.map((f) => (
          <button
            key={f.key}
            type="button"
            data-testid="filter-chip"
            onClick={() => go(f.off)}
            aria-label={`${f.label}: take this filter off`}
            className="tap inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-primary-soft px-3 text-caption font-medium text-primary-soft-foreground"
          >
            {f.label}
            <X className="size-3.5" aria-hidden />
          </button>
        ))}
      </div>

      {anyFilter ? (
        <div className="-mt-2 flex items-start justify-between gap-3 text-caption text-muted-foreground">
          <span data-testid="list-totals" className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-1.5">
            <span>{rows.length === 1 ? "1 payment" : `${rows.length} payments`}</span>
            {/* Under one of Home's numbers, its line above already says what these rows add up to. */}
            {!heading && (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex items-baseline gap-1">
                  <Term name="yourSpend" label="your spend" />
                  <span data-testid="list-your-spend" className="font-medium text-foreground"><Money cents={listed.yourSpend} /></span>
                </span>
                <span aria-hidden>·</span>
                <span className="inline-flex items-baseline gap-1">
                  <Term name="totalPaid" label="total paid" />
                  <span data-testid="list-total-paid" className="font-medium text-foreground"><Money cents={listed.totalPaid} /></span>
                </span>
              </>
            )}
          </span>
          <button
            type="button"
            className="tap inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 font-medium text-link"
            onClick={() => {
              go({ ...noFilters, view: latest.current.view });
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
            <span className="font-medium">{asks === 1 ? "1 payment needs" : `${asks} payments need`} you to pick what it matches</span>
            <span className="block text-caption text-muted-foreground">Tab won&apos;t guess which payment is the same money. It waits in To review.</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
        </Link>
      )}

      {tab.rows.length === 0 && tab.state.accounts.length === 0 ? (
        <ConnectFirst title="Your spending lands here">
          <p>Connect a card or Venmo and every payment shows up, sorted by category and ready to split with friends.</p>
        </ConnectFirst>
      ) : tab.rows.length === 0 ? (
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
      ) : rows.length === 0 ? (
        <EmptyState title="Nothing matches">
          <p>Try another search, or clear the filters.</p>
        </EmptyState>
      ) : (
        <ul ref={listRef} aria-label="Rows" className="flex flex-col gap-5">
          {groups.map((group, g) => {
            const firstBefore = group.rows[0]?.row.beforeTab && !groups[g - 1]?.rows[0]?.row.beforeTab;
            return (
              <li key={group.date} className="flex flex-col gap-2">
                {firstBefore && (
                  <p data-testid="before-tab-note" className="rounded-xl bg-secondary px-3 py-2 text-caption text-muted-foreground">
                    Before {startWords(tab.state.startDate)}, a week before you connected: shown as the bank labeled them. You
                    can still open and change any of them.
                  </p>
                )}
                <h2 className="text-[0.75rem] tracking-[0.04em] text-muted-foreground uppercase">{formatDay(group.date)}</h2>
                <ul className="divide-y border-b">
                  {group.rows.map((view) => {
                    const i = position.get(view.row.id) ?? -1;
                    return (
                      <RowItem
                        key={view.row.id}
                        view={view}
                        href={hrefOf(view.row.id)}
                        selected={i === selected}
                        unsaved={unsaved.get(view.row.id) ?? null}
                      />
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      {drawn.length < rows.length && (
        <div ref={more} data-testid="more-rows" className="py-4 text-center text-caption text-muted-foreground">
          Showing {drawn.length} of {rows.length}…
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

      <FiltersSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filters={shown}
        tab={tab}
        onApply={(next) => {
          setSheetOpen(false);
          // The sheet sets every filter but the view and the search, which stay as they are now.
          const { view: _view, q: _q, ...rest } = next;
          go(rest);
        }}
      />
    </div>
    {panelRow && <RowPanel view={panelRow} href={hrefOf(panelRow.row.id)} splitHref={splitHref(panelRow.row.id)} />}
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
