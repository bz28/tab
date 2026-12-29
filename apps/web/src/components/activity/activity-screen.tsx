"use client";

import { NEW_YORK, totals } from "@tab/ledger";
import { Check, ChevronRight, GitCompareArrows, Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Chip, FiltersSheet } from "@/components/activity/filters-sheet";
import { RowItem } from "@/components/activity/row-item";
import { RowPanel } from "@/components/activity/row-panel";
import { PendingPickCard } from "@/components/activity/pending-pick-card";
import { TieCard } from "@/components/activity/tie-card";
import { Term } from "@/components/info-tip";
import { Money } from "@/components/money";
import { PageHeader } from "@/components/page-header";
import { inputClass } from "@/components/sheet";
import { EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { peopleList } from "@/lib/labels/sheets";
import { useTabSaving, useTabStore, useTabView } from "@/lib/tab/store";
import {
  activeFilterCount,
  byDay,
  filterRows,
  filtersFrom,
  filtersToQuery,
  formatDay,
  noFilters,
  rowDate,
  toReviewCount,
  views,
  type Filters,
} from "@/lib/tab/views";
import { cn } from "@/lib/utils";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * Every row, newest first, grouped by day. To review is one of its views,
 * with ✓ Looks right on each row, or a swipe (right: looks right, left:
 * Split); on a laptop, J and K move through the list, Enter clears the row
 * in To review (opens it elsewhere), O opens it, S opens Split and Z undoes
 * the last Looks right. The selected row sits beside the list on a laptop.
 */
export function ActivityScreen() {
  const tab = useTabView();
  const store = useTabStore();
  const saving = useTabSaving();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fromAddress = useMemo(() => filtersFrom(new URLSearchParams(params.toString())), [params]);
  // With a sheet open over the list (Split from a swipe), the address is the sheet's: the list keeps the filters it had.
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
  const groups = byDay(rows);
  const reviewCount = toReviewCount(tab);
  const reviewing = filters.view === "review";
  const ties = filters.view === "all" || reviewing ? Object.keys(tab.ties) : [];
  const pendingPicks = filters.view === "all" || reviewing ? Object.keys(tab.pendingPicks) : [];
  const asks = ties.length + pendingPicks.length;


  const [sheetOpen, setSheetOpen] = useState(false);
  const [picked, setSelected] = useState(-1);
  // The selection stays on the list as it shrinks (rows leave To review).
  const selected = Math.min(picked, rows.length - 1);
  const position = new Map(rows.map((v, i) => [v.row.id, i]));
  const [notice, setNotice] = useState<{ text: string; undo?: string | undefined } | null>(null);
  const say = (text: string, undo?: string) => setNotice({ text, undo });
  // A notice (and its Undo) stays 5 seconds, then goes; Z still undoes the last change on a laptop.
  const lastUndo = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice((n) => (n === notice ? null : n)), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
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

  const looksRight = async (rowId: string) => {
    const row = rows.find((v) => v.row.id === rowId);
    // The row leaves the list at once (the store's optimistic update); an error brings it back.
    const outcome = await store.change({ kind: "review", rowId });
    if (!outcome.ok) return say(outcome.error);
    lastUndo.current = outcome.entry?.id;
    say(`${row?.row.name ?? "Row"} looks right.`, outcome.entry?.id);
  };
  const undo = async (entryId: string) => {
    lastUndo.current = undefined;
    const outcome = await store.undo(entryId);
    say(outcome.ok ? "Undone." : outcome.error);
  };
  const splitHref = (rowId: string) => `/activity/${encodeURIComponent(rowId)}/split?back=${encodeURIComponent(`/activity${query}`)}`;

  // J/K/Enter/O/S/Z on a laptop keyboard.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      const list = rows;
      const at = selected;
      const key = event.key.toLowerCase();
      if (key === "z") {
        if (!lastUndo.current) return;
        event.preventDefault();
        void undo(lastUndo.current);
        return;
      }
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
      if (event.key === "Enter" && reviewing) {
        event.preventDefault();
        if (!current.tie && !current.pendingPick) looksRight(current.row.id);
      } else if (event.key === "Enter" || key === "o") {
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
  const anyFilter = filterCount > 0 || search.trim() !== "";
  // What the rows on screen add up to (the ledger's totals for exactly these rows), so a number on Home matches its list.
  const listed = useMemo(() => totals(tab.state.ledger, { tz: NEW_YORK, rows: new Set(rows.map((v) => v.row.id)) }), [tab, rows]);

  // On a laptop the selected row (J/K, or the first) sits beside the list.
  const panelRow = rows[selected] ?? rows[0];

  return (
    <div className="grid gap-x-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title={
          reviewing ? (
            <>
              <span className="sr-only">Activity: </span>To review
            </>
          ) : (
            "Activity"
          )
        }
        count={reviewing && reviewCount > 0 ? reviewCount : undefined}
        action={
          // Looks right shows at once; this says the save is still on its way (don't close the tab yet).
          saving ? (
            <span data-testid="saving" className="text-caption text-muted-foreground">
              Saving…
            </span>
          ) : undefined
        }
      />

      <div className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search rows</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            ref={searchBox}
            defaultValue={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search"
            className={cn(inputClass, "pl-9")}
          />
        </label>
        <Button variant="outline" onClick={() => setSheetOpen(true)} aria-label={`Filters${filterCount ? `, ${filterCount} on` : ""}`}>
          <SlidersHorizontal aria-hidden />
          <span className="hidden sm:inline">Filters</span>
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
            {v.value === "review" ? (
              <>
                To review
                <span
                  className={cn(
                    "tabular-nums",
                    reviewCount > 0 && filters.view !== "review" && "text-attention",
                  )}
                >
                  {reviewCount}
                </span>
              </>
            ) : (
              v.label
            )}
          </Chip>
        ))}
      </div>

      {anyFilter ? (
        <div className="-mt-2 flex items-start justify-between gap-3 text-caption text-muted-foreground">
          <span data-testid="list-totals" className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-1.5">
            <span>{rows.length === 1 ? "1 row" : `${rows.length} rows`}</span>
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

      {/* What just happened, with Undo for 5 seconds: a quiet bar above the bottom bar (no confirm dialogs). */}
      <div
        role="status"
        className={cn(
          "fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-primary py-2 pr-2 pl-4 text-caption text-primary-foreground shadow-lg md:bottom-6",
          "data-[shown]:animate-in data-[shown]:fade-in-0 data-[shown]:slide-in-from-bottom-2",
          !notice && "sr-only",
        )}
        data-shown={notice ? "" : undefined}
      >
        <span className="min-w-0">{notice?.text}</span>
        {notice?.undo && (
          <button
            type="button"
            className="tap press h-9 shrink-0 rounded-full px-3 font-semibold text-primary-foreground underline-offset-4 hover:underline"
            onClick={() => void undo(notice.undo!)}
          >
            Undo
          </button>
        )}
      </div>

      {reviewing
        ? [
            ...ties.map((id) => <TieCard key={id} rowId={id} onDone={(text) => say(text)} />),
            ...pendingPicks.map((id) => <PendingPickCard key={id} rowId={id} onDone={(text) => say(text)} />),
          ]
        : asks > 0 && (
            <button
              type="button"
              onClick={() => {
                  go({ ...noFilters, view: "review" });
              }}
              className="press flex items-center gap-3 rounded-2xl bg-attention-soft/70 p-4 text-left hover:bg-attention-soft"
            >
              <GitCompareArrows className="size-4 shrink-0 text-attention" aria-hidden />
              <span className="flex-1">
                <span className="font-medium">
                  {asks === 1 ? "1 row needs" : `${asks} rows need`} you to pick its match
                </span>
                <span className="block text-caption text-muted-foreground">Tab won&apos;t guess which row is the same money.</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </button>
          )}

      {reviewing && reviewCount > 0 && (
        <p className="text-caption text-muted-foreground">
          Each row already counts as just yours, in the bank&apos;s category (marked ?). Swipe right or tap ✓ when that looks
          right; swipe left to split. Undo shows for 5 seconds.
        </p>
      )}

      {tab.rows.length === 0 ? (
        <EmptyState
          title="No rows yet"
          action={
            <Button asChild variant="outline">
              <Link href="/accounts">Go to Accounts</Link>
            </Button>
          }
        >
          <p>
            Every <Term name="row" label="row" /> from your banks and Venmo lands here once an account is connected.
          </p>
        </EmptyState>
      ) : rows.length === 0 ? (
        reviewing && !anyFilter ? (
          <CaughtUp />
        ) : (
          <EmptyState title="No rows match">
            <p>Try another search, or clear the filters.</p>
          </EmptyState>
        )
      ) : (
        <ul ref={listRef} aria-label="Rows" className="flex flex-col gap-5">
          {groups.map((group, g) => {
            const firstBefore = group.rows[0]?.row.beforeTab && !groups[g - 1]?.rows[0]?.row.beforeTab;
            return (
              <li key={group.date} className="flex flex-col gap-2">
                {firstBefore && (
                  <p data-testid="before-tab-note" className="rounded-xl bg-secondary px-3 py-2 text-caption text-muted-foreground">
                    Before you connected on {formatDay(tab.state.startDate)}: shown as the bank labeled them. You can still
                    open and change any of them.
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
                        reviewing={reviewing}
                        selected={i === selected}
                        onLooksRight={() => {
                          setSelected(i);
                          looksRight(view.row.id);
                        }}
                        onSplit={() => router.push(splitHref(view.row.id))}
                      />
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}

      <p className="hidden flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground md:flex">
        <span>
          <Kbd>J</Kbd> <Kbd>K</Kbd> move
        </span>
        <span>
          <Kbd>Enter</Kbd> {reviewing ? "looks right" : "open"}
        </span>
        <span>
          <Kbd>O</Kbd> open
        </span>
        <span>
          <Kbd>S</Kbd> split
        </span>
        <span>
          <Kbd>Z</Kbd> undo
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
    {panelRow && <RowPanel view={panelRow} href={hrefOf(panelRow.row.id)} splitHref={splitHref(panelRow.row.id)} reviewing={reviewing} onLooksRight={() => looksRight(panelRow.row.id)} />}
    </div>
  );
}

/** To review at zero: what's done, who still owes you, and where to go next. */
function CaughtUp() {
  const tab = useTabView();
  // The same number as Home's Owed to you (today's balance, net of anyone you owe), never a sum of its own.
  const { total, people } = peopleList(tab.state);
  const owing = people.filter((p) => p.owesYou > 0);
  const last = tab.rows.reduce((day, v) => (v.row.removed || rowDate(v.row) <= day ? day : rowDate(v.row)), "");
  const names = owing.map((p) => p.name.split(" ")[0] ?? p.name);
  const who = names.length <= 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return (
    <div data-slot="empty-state" className="flex flex-col items-center gap-3 py-16 text-center">
      <span aria-hidden className="flex size-18 items-center justify-center rounded-full bg-positive text-white">
        <Check className="size-8" strokeWidth={2.5} />
      </span>
      <p className="hero text-[2.25rem] leading-tight">All caught up</p>
      <p className="max-w-72 text-muted-foreground">
        {last ? `Everything through ${formatDay(last)} is labeled.` : "Everything is labeled."}{" "}
        {who && total > 0 ? (
          <>
            {who} still {owing.length === 1 ? "owes" : "owe"} you{" "}
            <span data-testid="caught-up-owed">
              <Money cents={total} wholeDollars />
            </span>
            .
          </>
        ) : (
          "No one owes you anything."
        )}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <Button asChild>
          <Link href="/activity">See all rows</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/people">People</Link>
        </Button>
      </div>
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
